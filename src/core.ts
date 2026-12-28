import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  NotFoundError,
  PocketAlertError,
  makeAPIError,
  parseRetryAfter,
} from './errors';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'DELETE';

/** Any fetch-compatible function (global `fetch`, undici, a test double). */
export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface RequestOptions {
  /** Sent as `Idempotency-Key`. `messages.send` generates one per call when omitted. */
  idempotencyKey?: string | undefined;
  /** Per-attempt timeout in milliseconds. */
  timeout?: number | undefined;
  maxRetries?: number | undefined;
  signal?: AbortSignal | undefined;
  headers?: Record<string, string> | undefined;
}

export type QueryValue = string | number | boolean | undefined;

export interface RequestSpec {
  method: HttpMethod;
  path: string;
  query?: Record<string, QueryValue> | undefined;
  json?: unknown;
  form?: FormData | undefined;
}

export interface TransportConfig {
  baseURL: string;
  timeout: number;
  maxRetries: number;
  fetch: FetchLike;
  headers: Headers;
}

/** Tagged template that URL-encodes every interpolated path parameter. */
export function path(strings: TemplateStringsArray, ...params: string[]): string {
  return strings.reduce(
    (result, part, i) => result + part + (i < params.length ? encodeURIComponent(params[i]!) : ''),
    '',
  );
}

const RETRYABLE_STATUSES = new Set([408, 500, 502, 503, 504]);
const MAX_RETRY_AFTER_SECONDS = 60;
const INITIAL_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 8000;

type AttemptResult = { ok: true; text: string } | { ok: false; error: PocketAlertError };

export class Transport {
  constructor(private readonly config: TransportConfig) {}

  async request<T>(spec: RequestSpec, options: RequestOptions = {}): Promise<T> {
    const text = await this.execute(spec, options);
    if (text.trim() === '') return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch (cause) {
      throw new PocketAlertError(`Invalid JSON in response to ${spec.method} ${spec.path}`, {
        cause,
      });
    }
  }

  async requestVoid(spec: RequestSpec, options: RequestOptions = {}): Promise<void> {
    await this.execute(spec, options);
  }

  private async execute(spec: RequestSpec, options: RequestOptions): Promise<string> {
    // URL parsing drops empty and dot segments, so such an id would address the whole collection.
    const segments = spec.path.split('/').slice(1);
    if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
      throw new PocketAlertError(`Invalid id in ${spec.method} ${spec.path}`);
    }

    const url = this.buildURL(spec.path, spec.query);
    const init = this.buildInit(spec, options);
    const maxRetries = options.maxRetries ?? this.config.maxRetries;
    const timeout = options.timeout ?? this.config.timeout;

    for (let attempt = 0; ; attempt++) {
      const result = await this.attempt(url, init, timeout, options.signal);
      if (result.ok) return result.text;

      const delay = attempt < maxRetries ? retryDelayMs(spec.method, result.error, attempt) : null;
      if (delay === null) throw result.error;
      await clock.sleep(delay, options.signal);
    }
  }

  private async attempt(
    url: string,
    init: RequestInit,
    timeout: number,
    signal: AbortSignal | undefined,
  ): Promise<AttemptResult> {
    if (signal?.aborted) return { ok: false, error: new APIUserAbortError() };

    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeout);
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });

    try {
      const response = await this.config.fetch(url, { ...init, signal: controller.signal });
      // The body is read inside the timeout window: a server that stalls mid-body must not hang the caller.
      const text = await response.text();
      if (response.ok) return { ok: true, text };
      return {
        ok: false,
        error: makeAPIError(response.status, text, response.headers, response.statusText),
      };
    } catch (cause) {
      if (signal?.aborted) return { ok: false, error: new APIUserAbortError(undefined, { cause }) };
      if (timedOut) {
        return {
          ok: false,
          error: new APIConnectionTimeoutError(`Request timed out after ${timeout} ms`, { cause }),
        };
      }
      const detail = cause instanceof Error ? `: ${cause.message}` : '';
      return { ok: false, error: new APIConnectionError(`Connection error${detail}`, { cause }) };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
    }
  }

  private buildURL(path: string, query: Record<string, QueryValue> | undefined): string {
    const url = `${this.config.baseURL}${path}`;
    if (!query) return url;
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null) search.append(key, String(value));
    }
    const qs = search.toString();
    return qs ? `${url}?${qs}` : url;
  }

  private buildInit(spec: RequestSpec, options: RequestOptions): RequestInit {
    const headers = new Headers(this.config.headers);
    let body: BodyInit | undefined;
    if (spec.form) {
      // fetch sets the multipart Content-Type itself, including the boundary.
      body = spec.form;
    } else if (spec.json !== undefined) {
      headers.set('Content-Type', 'application/json');
      body = JSON.stringify(spec.json);
    }
    if (options.idempotencyKey) headers.set('Idempotency-Key', options.idempotencyKey);
    for (const [name, value] of Object.entries(options.headers ?? {})) headers.set(name, value);

    // No API call needs one, and fetch would forward the Token header to another host.
    const init: RequestInit = { method: spec.method, headers, redirect: 'manual' };
    if (body !== undefined) init.body = body;
    return init;
  }
}

/**
 * Milliseconds to wait before retrying, or `null` when the failure must surface.
 *
 * POST is never retried on network errors or 5xx: `POST /v1/messages` is not idempotent
 * server-side yet, so a retry could deliver a duplicate push. A 429 stored nothing, so it
 * is retried for any method, but only when the wait is short; the daily limit answers
 * with hours and should fail fast.
 */
export function retryDelayMs(
  method: HttpMethod,
  error: PocketAlertError,
  attempt: number,
  random: () => number = Math.random,
): number | null {
  if (error instanceof APIUserAbortError) return null;
  if (error instanceof APIConnectionError) {
    return method === 'POST' ? null : backoffMs(attempt, random);
  }
  if (!(error instanceof APIError)) return null;

  const retryAfter = parseRetryAfter(error.headers.get('retry-after'));
  const usableRetryAfter =
    retryAfter !== null && retryAfter <= MAX_RETRY_AFTER_SECONDS ? retryAfter * 1000 : null;

  if (error.status === 429) return usableRetryAfter;
  if (method === 'POST' || error instanceof NotFoundError) return null;
  if (!RETRYABLE_STATUSES.has(error.status)) return null;
  return usableRetryAfter ?? backoffMs(attempt, random);
}

export function backoffMs(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(INITIAL_BACKOFF_MS * 2 ** attempt, MAX_BACKOFF_MS);
  const jitter = 0.75 + random() * 0.5;
  return base * jitter;
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  if (signal?.aborted) return Promise.reject(new APIUserAbortError());
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new APIUserAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

/** Indirection so tests can observe delays and move time without waiting. */
export const clock = { sleep, now: (): number => Date.now() };
