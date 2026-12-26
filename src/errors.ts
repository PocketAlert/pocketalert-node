import type { Question } from './types';

export class PocketAlertError extends Error {
  override name = 'PocketAlertError';
}

export interface APIErrorInit {
  status: number;
  message: string;
  body: unknown;
  headers: Headers;
}

/** Any non-2xx response. */
export class APIError extends PocketAlertError {
  override name = 'APIError';
  readonly status: number;
  /** Parsed JSON body when the response was JSON, otherwise the raw text. */
  readonly body: unknown;
  readonly headers: Headers;

  constructor({ status, message, body, headers }: APIErrorInit) {
    super(message);
    this.status = status;
    this.body = body;
    this.headers = headers;
  }
}

export class BadRequestError extends APIError {
  override name = 'BadRequestError';
}

export class AuthenticationError extends APIError {
  override name = 'AuthenticationError';
}

export class PermissionDeniedError extends APIError {
  override name = 'PermissionDeniedError';
}

/** 404, or a 500 whose `error` is exactly `record not found` (how the API reports most missing resources). */
export class NotFoundError extends APIError {
  override name = 'NotFoundError';
}

export class ConflictError extends APIError {
  override name = 'ConflictError';
}

export class UnprocessableEntityError extends APIError {
  override name = 'UnprocessableEntityError';
}

export class RateLimitError extends APIError {
  override name = 'RateLimitError';
  readonly limit: number | null;
  readonly used: number | null;
  /** RFC 3339 instant the daily counter resets. */
  readonly resets_at: string | null;
  /** Seconds from the `Retry-After` header. */
  readonly retry_after: number | null;

  constructor(init: APIErrorInit) {
    super(init);
    const body = isRecord(init.body) ? init.body : {};
    this.limit = typeof body.limit === 'number' ? body.limit : null;
    this.used = typeof body.used === 'number' ? body.used : null;
    this.resets_at = typeof body.resets_at === 'string' ? body.resets_at : null;
    this.retry_after = parseRetryAfter(init.headers.get('retry-after'));
  }
}

export class InternalServerError extends APIError {
  override name = 'InternalServerError';
}

export class APIConnectionError extends PocketAlertError {
  override name = 'APIConnectionError';

  constructor(message = 'Connection error', options?: ErrorOptions) {
    super(message, options);
  }
}

export class APIConnectionTimeoutError extends APIConnectionError {
  override name = 'APIConnectionTimeoutError';

  constructor(message = 'Request timed out', options?: ErrorOptions) {
    super(message, options);
  }
}

/** The caller's `AbortSignal` fired. Never retried. */
export class APIUserAbortError extends PocketAlertError {
  override name = 'APIUserAbortError';

  constructor(message = 'Request was aborted', options?: ErrorOptions) {
    super(message, options);
  }
}

/** `ask()` ended without an answer; `question` is the last state seen. */
export class QuestionTimeoutError extends PocketAlertError {
  override name = 'QuestionTimeoutError';
  readonly question: Question;

  constructor(question: Question, message = `Question ${question.tid} was not answered in time`) {
    super(message);
    this.question = question;
  }
}

/** The question was cancelled before anyone answered it. */
export class QuestionCancelledError extends PocketAlertError {
  override name = 'QuestionCancelledError';
  readonly question: Question;

  constructor(question: Question, message = `Question ${question.tid} was cancelled`) {
    super(message);
    this.question = question;
  }
}

const RECORD_NOT_FOUND = 'record not found';

export function makeAPIError(status: number, rawBody: string, headers: Headers, statusText = '') {
  const body = parseJSONOrText(rawBody);
  const errorField = isRecord(body) && typeof body.error === 'string' ? body.error : undefined;
  const message = errorField ?? (rawBody.trim() || statusText || `HTTP ${status}`);
  const init: APIErrorInit = { status, message, body, headers };

  switch (status) {
    case 400:
      return new BadRequestError(init);
    case 401:
      return new AuthenticationError(init);
    case 403:
      return new PermissionDeniedError(init);
    case 404:
      return new NotFoundError(init);
    case 409:
      return new ConflictError(init);
    case 422:
      return new UnprocessableEntityError(init);
    case 429:
      return new RateLimitError(init);
  }
  if (status === 500 && errorField === RECORD_NOT_FOUND) return new NotFoundError(init);
  if (status >= 500) return new InternalServerError(init);
  return new APIError(init);
}

/** Seconds, from either delta-seconds or an HTTP date. */
export function parseRetryAfter(value: string | null): number | null {
  if (value === null || value.trim() === '') return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return Math.max(0, seconds);
  const date = Date.parse(value);
  if (Number.isNaN(date)) return null;
  return Math.max(0, (date - Date.now()) / 1000);
}

function parseJSONOrText(text: string): unknown {
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
