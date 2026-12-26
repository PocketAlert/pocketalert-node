import { clock, type RequestOptions } from './core';
import {
  APIConnectionError,
  APIUserAbortError,
  InternalServerError,
  QuestionCancelledError,
  QuestionTimeoutError,
  RateLimitError,
} from './errors';
import type { Questions } from './resources/questions';
import type { AskParams, Question } from './types';

const DEFAULT_QUESTION_TIMEOUT_S = 3600;
// The server expires the question itself; the grace lets that final state reach us.
const EXPIRY_GRACE_MS = 30_000;
const CANCEL_TIMEOUT_MS = 5_000;
const MAX_RETRY_AFTER_MS = 60_000;

/**
 * Tunables for `ask()`. Mutable only so tests can run the polling loop fast.
 * @internal
 */
export const askTiming = {
  /** Seconds per long-poll; proxies cut requests held much longer than this. */
  waitSlice: 25,
  /** Minimum gap between poll starts, even when the server answers at once. */
  minPollIntervalMs: 1000,
};

export async function ask(
  questions: Questions,
  params: AskParams,
  options: RequestOptions = {},
): Promise<Question> {
  const deadline =
    clock.now() + (params.timeout ?? DEFAULT_QUESTION_TIMEOUT_S) * 1000 + EXPIRY_GRACE_MS;
  const { signal } = options;
  // Created without waiting and without the caller's signal: an abort while
  // the create is in flight would leave a question on the phone whose id we
  // never learn. Long waits happen only in the polls, which can be aborted.
  const { signal: _ignored, ...createOptions } = options;
  let question = await questions.create({ ...params, wait: 0 }, createOptions);
  if (signal?.aborted && question.status === 'pending') {
    await cancelQuietly(questions, question.tid);
    throw new APIUserAbortError();
  }

  try {
    let lastPoll = clock.now();
    let extraDelay = 0;
    while (question.status === 'pending') {
      const sinceLastPoll = clock.now() - lastPoll;
      await clock.sleep(
        Math.max(askTiming.minPollIntervalMs - sinceLastPoll, extraDelay, 0),
        signal,
      );
      extraDelay = 0;

      const remainingMs = deadline - clock.now();
      if (remainingMs <= 0) break;
      const wait = Math.max(1, Math.min(askTiming.waitSlice, Math.ceil(remainingMs / 1000)));

      lastPoll = clock.now();
      try {
        question = await questions.get(question.tid, { wait }, options);
      } catch (error) {
        if (!isTransient(error)) throw error;
        if (error instanceof RateLimitError && error.retry_after !== null) {
          extraDelay = Math.min(error.retry_after * 1000, MAX_RETRY_AFTER_MS);
        }
      }
    }
  } catch (error) {
    if (error instanceof APIUserAbortError || signal?.aborted) {
      await cancelQuietly(questions, question.tid);
    }
    throw error;
  }

  // Our deadline passed with the question still open: take it back so the
  // phone stops offering it, and keep an answer that slipped in meanwhile.
  const timedOut = question.status === 'pending';
  if (timedOut) {
    question = (await cancelQuietly(questions, question.tid)) ?? question;
  }

  switch (question.status) {
    case 'answered':
      return question;
    case 'expired':
      if (question.answer) return question;
      throw new QuestionTimeoutError(question);
    case 'cancelled':
      // Cancelled by our own deadline: that is a timeout to the caller.
      if (timedOut) throw new QuestionTimeoutError(question);
      throw new QuestionCancelledError(question);
    default:
      throw new QuestionTimeoutError(question);
  }
}

function isTransient(error: unknown): boolean {
  return (
    error instanceof APIConnectionError ||
    error instanceof RateLimitError ||
    error instanceof InternalServerError
  );
}

// Best effort so the push disappears from the phone; returns the question's
// final state when the API answered.
async function cancelQuietly(questions: Questions, tid: string): Promise<Question | null> {
  try {
    return await questions.cancel(tid, { timeout: CANCEL_TIMEOUT_MS, maxRetries: 0 });
  } catch {
    // Ignored: the question will expire on its own.
    return null;
  }
}
