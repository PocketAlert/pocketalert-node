import { path, type RequestOptions, type Transport } from '../core';
import type {
  Question,
  QuestionCreateParams,
  QuestionGetParams,
  QuestionListParams,
} from '../types';

/** Long-polls hold the connection for `wait` seconds, so the attempt timeout must outlast it. */
const LONG_POLL_MARGIN_MS = 15_000;

export class Questions {
  constructor(private readonly transport: Transport) {}

  /**
   * Asks a question on the phone. `status` is `pending` unless it was answered within `wait`.
   * Never retried on network errors or 5xx: a retry would send a second push.
   */
  create(params: QuestionCreateParams, options?: RequestOptions): Promise<Question> {
    return this.transport.request(
      { method: 'POST', path: '/v1/ask', json: params },
      longPollOptions(params.wait, options),
    );
  }

  /** With `wait`, holds the request open up to that many seconds while the question is pending. */
  get(tid: string, params: QuestionGetParams = {}, options?: RequestOptions): Promise<Question> {
    return this.transport.request(
      { method: 'GET', path: path`/v1/ask/${tid}`, query: { wait: params.wait } },
      longPollOptions(params.wait, options),
    );
  }

  /** The newest 50 questions. */
  list(params: QuestionListParams = {}, options?: RequestOptions): Promise<Question[]> {
    return this.transport.request(
      { method: 'GET', path: '/v1/ask', query: { status: params.status } },
      options,
    );
  }

  /** Removes the push from the phone. A closed question is returned unchanged. */
  cancel(tid: string, options?: RequestOptions): Promise<Question> {
    return this.transport.request({ method: 'POST', path: path`/v1/ask/${tid}/cancel` }, options);
  }
}

function longPollOptions(
  wait: number | undefined,
  options: RequestOptions | undefined,
): RequestOptions | undefined {
  if (!wait || wait <= 0) return options;
  // A caller's shorter timeout would cut every long-poll; never go below it.
  return {
    ...options,
    timeout: Math.max(options?.timeout ?? 0, wait * 1000 + LONG_POLL_MARGIN_MS),
  };
}
