import { ask } from './ask';
import { Transport, type FetchLike, type RequestOptions } from './core';
import { PocketAlertError } from './errors';
import { ApiKeys } from './resources/api-keys';
import { Applications } from './resources/applications';
import { Devices } from './resources/devices';
import { Messages } from './resources/messages';
import { Questions } from './resources/questions';
import { ScheduledMessages } from './resources/scheduled-messages';
import { Webhooks } from './resources/webhooks';
import type { AskParams, Question } from './types';
import { VERSION } from './version';

export const DEFAULT_BASE_URL = 'https://api.pocketalert.app';
export const DEFAULT_TIMEOUT_MS = 30_000;
export const DEFAULT_MAX_RETRIES = 2;

export interface ClientOptions {
  /** Sent as the `Token` header. Defaults to `process.env.POCKETALERT_API_KEY`. */
  apiKey?: string | undefined;
  /** JWT sent as `Authorization: Bearer <token>`; an alternative to `apiKey`. */
  bearerToken?: string | undefined;
  /** Defaults to `process.env.POCKETALERT_BASE_URL`, else `https://api.pocketalert.app`. */
  baseURL?: string | undefined;
  /** Per-attempt timeout in milliseconds. Default 30 000. */
  timeout?: number | undefined;
  /** Extra attempts after a retryable failure. Default 2. */
  maxRetries?: number | undefined;
  /** Custom fetch implementation. Defaults to the global `fetch`. */
  fetch?: FetchLike | undefined;
  /** Headers sent with every request. */
  defaultHeaders?: Record<string, string> | undefined;
}

export class PocketAlert {
  readonly baseURL: string;
  readonly timeout: number;
  readonly maxRetries: number;

  readonly messages: Messages;
  readonly scheduledMessages: ScheduledMessages;
  readonly applications: Applications;
  readonly devices: Devices;
  readonly webhooks: Webhooks;
  readonly apiKeys: ApiKeys;
  readonly questions: Questions;

  constructor(options: ClientOptions = {}) {
    const bearerToken = options.bearerToken || undefined;
    const apiKey =
      options.apiKey || (bearerToken === undefined ? readEnv('POCKETALERT_API_KEY') : undefined);
    if (!apiKey && !bearerToken) {
      throw new PocketAlertError(
        'Missing credentials: pass `apiKey` or `bearerToken`, or set the POCKETALERT_API_KEY environment variable.',
      );
    }

    const fetchImpl = options.fetch ?? globalThis.fetch?.bind(globalThis);
    if (!fetchImpl) {
      throw new PocketAlertError('No global `fetch` found; pass the `fetch` option.');
    }

    this.baseURL = (options.baseURL || readEnv('POCKETALERT_BASE_URL') || DEFAULT_BASE_URL).replace(
      /\/+$/,
      '',
    );
    this.timeout = options.timeout ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;

    const headers = new Headers({
      Accept: 'application/json',
      'User-Agent': `pocketalert-node/${VERSION}`,
    });
    if (apiKey) headers.set('Token', apiKey);
    if (bearerToken) headers.set('Authorization', `Bearer ${bearerToken}`);
    for (const [name, value] of Object.entries(options.defaultHeaders ?? {})) {
      headers.set(name, value);
    }

    const transport = new Transport({
      baseURL: this.baseURL,
      timeout: this.timeout,
      maxRetries: this.maxRetries,
      fetch: fetchImpl,
      headers,
    });

    this.messages = new Messages(transport);
    this.scheduledMessages = new ScheduledMessages(transport);
    this.applications = new Applications(transport);
    this.devices = new Devices(transport);
    this.webhooks = new Webhooks(transport);
    this.apiKeys = new ApiKeys(transport);
    this.questions = new Questions(transport);
  }

  /**
   * Asks a question on the phone and waits for the answer, long-polling in 25 s slices.
   *
   * Resolves with the answered question, or an expired one whose `default_answer` was applied
   * (`answer.default === true`). Throws `QuestionTimeoutError` when it expires unanswered and
   * `QuestionCancelledError` when it is cancelled. When `signal` aborts, the question is
   * cancelled (best effort) so the push disappears, and `APIUserAbortError` is thrown.
   */
  ask(params: AskParams, options?: RequestOptions): Promise<Question> {
    return ask(this.questions, params, options);
  }
}

// `process` is read through globalThis so the SDK also loads where it is missing (browsers, edge
// workers), and reading is guarded because some runtimes (Deno without --allow-env) throw on access.
function readEnv(name: string): string | undefined {
  try {
    const { process } = globalThis as { process?: { env?: Record<string, string | undefined> } };
    return process?.env?.[name]?.trim() || undefined;
  } catch {
    return undefined;
  }
}
