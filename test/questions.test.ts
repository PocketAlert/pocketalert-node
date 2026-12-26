import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import {
  APIConnectionTimeoutError,
  APIUserAbortError,
  BadRequestError,
  InternalServerError,
  QuestionCancelledError,
  QuestionTimeoutError,
  type Question,
} from '../src';
import { askTiming } from '../src/ask';
import { clock } from '../src/core';
import { jsonBody, jsonResponse, makeClient, mockFetch } from './helpers';

const pending: Question = {
  tid: 'q1',
  status: 'pending',
  question: 'Deploy v1.4.2 to production?',
  options: [
    { id: 'approve', label: 'Approve' },
    { id: 'deny', label: 'Deny' },
  ],
  allow_text: false,
  answer: null,
  answered_at: null,
  expires_at: '2026-12-20T11:00:00Z',
  created_at: '2026-12-20T10:00:00Z',
  message_tid: 'm1',
};
const answered: Question = {
  ...pending,
  status: 'answered',
  answer: { option: 'approve', label: 'Approve', text: null },
  answered_at: '2026-12-20T10:01:12Z',
};
const expiredWithDefault: Question = {
  ...pending,
  status: 'expired',
  default_answer: 'deny',
  answer: { option: 'deny', label: 'Deny', text: null, default: true },
};
const expired: Question = { ...pending, status: 'expired' };
const cancelled: Question = { ...pending, status: 'cancelled' };

describe('questions resource', () => {
  it('create sends every param and a long-poll wait', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(pending, 201));
    const params = {
      question: 'Deploy?',
      title: 'Release',
      details: 'v1.4.2',
      options: ['Ship', { id: 'no', label: 'Stop', auth: true, destructive: true }],
      allow_text: true,
      text_placeholder: 'Why?',
      default_answer: 'no',
      timeout: 600,
      wait: 10,
      application_id: 'a1',
      device_id: 'all',
      level: 'high' as const,
      callback_url: 'https://example.com/hook',
    };
    expect(await makeClient(fetch).questions.create(params)).toEqual(pending);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/v1/ask');
    expect(jsonBody(calls[0])).toEqual(params);
  });

  it('get passes wait as a query param', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(answered), jsonResponse(answered));
    const client = makeClient(fetch);
    await client.questions.get('q/1', { wait: 25 });
    await client.questions.get('q1');
    expect(calls[0]!.url.pathname).toBe('/v1/ask/q%2F1');
    expect(calls[0]!.url.searchParams.get('wait')).toBe('25');
    expect(calls[1]!.url.search).toBe('');
  });

  it('list filters by status', async () => {
    const { fetch, calls } = mockFetch(jsonResponse([answered]));
    expect(await makeClient(fetch).questions.list({ status: 'answered' })).toEqual([answered]);
    expect(calls[0]!.url.pathname).toBe('/v1/ask');
    expect(calls[0]!.url.searchParams.get('status')).toBe('answered');
  });

  it('cancel posts to the cancel endpoint', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(cancelled));
    expect(await makeClient(fetch).questions.cancel('q1')).toEqual(cancelled);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/v1/ask/q1/cancel');
  });

  describe('long-poll timeout', () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it('extends the attempt timeout to wait + 15 s', async () => {
      vi.useFakeTimers();
      const hang = (request: { signal: AbortSignal | null | undefined }) =>
        new Promise<Response>((_, reject) => {
          request.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      const { fetch } = mockFetch(hang);
      const result = makeClient(fetch, { maxRetries: 0 }).questions.get('q1', { wait: 25 });
      const settled = vi.fn();
      result.then(settled, settled);

      await vi.advanceTimersByTimeAsync(39_000);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_500);
      await expect(result).rejects.toBeInstanceOf(APIConnectionTimeoutError);
    });

    it('never shortens a long-poll below wait + 15 s, even with a caller timeout', async () => {
      vi.useFakeTimers();
      const hang = (request: { signal: AbortSignal | null | undefined }) =>
        new Promise<Response>((_, reject) => {
          request.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        });
      const { fetch } = mockFetch(hang);
      const result = makeClient(fetch, { maxRetries: 0 }).questions.get(
        'q1',
        { wait: 25 },
        { timeout: 5_000 },
      );
      const settled = vi.fn();
      result.then(settled, settled);

      await vi.advanceTimersByTimeAsync(39_000);
      expect(settled).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1_500);
      await expect(result).rejects.toBeInstanceOf(APIConnectionTimeoutError);
    });
  });
});

describe('ask', () => {
  let now: number;
  let sleep: MockInstance<typeof clock.sleep>;

  beforeEach(() => {
    now = 1_000_000;
    vi.spyOn(clock, 'now').mockImplementation(() => now);
    sleep = vi.spyOn(clock, 'sleep').mockImplementation(async (ms, signal) => {
      if (signal?.aborted) throw new APIUserAbortError();
      now += ms;
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns at once when answered within the first wait', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(answered, 201));
    const result = await makeClient(fetch).ask({ question: 'Deploy?', timeout: 600 });

    expect(result.answer?.option).toBe('approve');
    expect(calls).toHaveLength(1);
    expect(jsonBody(calls[0])).toEqual({ question: 'Deploy?', timeout: 600, wait: 0 });
  });

  it('polls a pending question with wait slices and at least 1 s between polls', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      jsonResponse(pending),
      jsonResponse(answered),
    );
    const result = await makeClient(fetch).ask({ question: 'Deploy?' });

    expect(result).toEqual(answered);
    expect(calls.map((c) => `${c.method} ${c.url.pathname}${c.url.search}`)).toEqual([
      'POST /v1/ask',
      'GET /v1/ask/q1?wait=25',
      'GET /v1/ask/q1?wait=25',
    ]);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 1000]);
  });

  it('does not add a gap after a long-poll that took longer than the minimum', async () => {
    const { fetch } = mockFetch(
      jsonResponse(pending, 201),
      () => {
        now += 25_000;
        return jsonResponse(pending);
      },
      jsonResponse(answered),
    );
    await makeClient(fetch).ask({ question: 'Deploy?' });
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 0]);
  });

  it('returns an expired question whose default answer was applied', async () => {
    const { fetch } = mockFetch(jsonResponse(pending, 201), jsonResponse(expiredWithDefault));
    const result = await makeClient(fetch).ask({ question: 'Deploy?', default_answer: 'deny' });
    expect(result.answer).toEqual({ option: 'deny', label: 'Deny', text: null, default: true });
  });

  it('throws QuestionTimeoutError when it expires without an answer', async () => {
    const { fetch } = mockFetch(jsonResponse(pending, 201), jsonResponse(expired));
    const error = await makeClient(fetch)
      .ask({ question: 'Deploy?' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QuestionTimeoutError);
    expect((error as QuestionTimeoutError).question).toEqual(expired);
  });

  it('throws QuestionCancelledError when it is cancelled', async () => {
    const { fetch } = mockFetch(jsonResponse(pending, 201), jsonResponse(cancelled));
    const error = await makeClient(fetch)
      .ask({ question: 'Deploy?' })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(QuestionCancelledError);
    expect((error as QuestionCancelledError).question.status).toBe('cancelled');
  });

  it('stops at the question timeout plus grace and shortens the last wait', async () => {
    const longPoll = () => {
      now += 25_000;
      return jsonResponse(pending);
    };
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      longPoll,
      longPoll,
      (request) => {
        now += Number(request.url.searchParams.get('wait')) * 1000;
        return jsonResponse(pending);
      },
      jsonResponse({ ...pending, status: 'cancelled' }),
    );
    const error = await makeClient(fetch)
      .ask({ question: 'Deploy?', timeout: 30 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(QuestionTimeoutError);
    expect((error as QuestionTimeoutError).question.status).toBe('cancelled');
    expect(calls.map((c) => c.url.searchParams.get('wait'))).toEqual([null, '25', '25', '9', null]);
    expect(calls[4]!.url.pathname).toBe('/v1/ask/q1/cancel');
  });

  it('keeps an answer that arrived just before the deadline cancel', async () => {
    const longPoll = (request: { url: URL }) => {
      now += Number(request.url.searchParams.get('wait')) * 1000;
      return jsonResponse(pending);
    };
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      longPoll,
      longPoll,
      longPoll,
      jsonResponse(answered),
    );
    const question = await makeClient(fetch).ask({ question: 'Deploy?', timeout: 30 });
    expect(question.status).toBe('answered');
    expect(calls.at(-1)!.url.pathname).toBe('/v1/ask/q1/cancel');
  });

  it('keeps polling through transient errors', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      jsonResponse({ error: 'unavailable' }, 503),
      new TypeError('fetch failed'),
      jsonResponse({ error: 'slow down' }, 429, { 'Retry-After': '5' }),
      jsonResponse(answered),
    );
    const result = await makeClient(fetch, { maxRetries: 0 }).ask({ question: 'Deploy?' });

    expect(result).toEqual(answered);
    expect(calls).toHaveLength(5);
    expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([1000, 1000, 1000, 5000]);
  });

  it('propagates non-transient errors while polling', async () => {
    const { fetch } = mockFetch(
      jsonResponse(pending, 201),
      jsonResponse({ error: 'bad wait' }, 400),
    );
    await expect(makeClient(fetch).ask({ question: 'Deploy?' })).rejects.toBeInstanceOf(
      BadRequestError,
    );
  });

  it('does not retry POST /v1/ask on 5xx', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'boom' }, 503),
      jsonResponse(pending, 201),
    );
    await expect(makeClient(fetch).ask({ question: 'Deploy?' })).rejects.toBeInstanceOf(
      InternalServerError,
    );
    expect(calls).toHaveLength(1);
  });

  it('cancels the question when the caller aborts, then rethrows the abort', async () => {
    const controller = new AbortController();
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      () => {
        controller.abort();
        throw new Error('aborted');
      },
      jsonResponse(cancelled),
    );
    await expect(
      makeClient(fetch).ask({ question: 'Deploy?' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(APIUserAbortError);

    const cancel = calls[2]!;
    expect(`${cancel.method} ${cancel.url.pathname}`).toBe('POST /v1/ask/q1/cancel');
    expect(cancel.signal?.aborted).toBe(false);
  });

  it('ignores a failed cancel after an abort', async () => {
    const controller = new AbortController();
    const { fetch, calls } = mockFetch(
      jsonResponse(pending, 201),
      jsonResponse(pending),
      jsonResponse({ error: 'boom' }, 500),
    );
    sleep.mockImplementation(async (ms, signal) => {
      if (calls.length === 2) controller.abort();
      if (signal?.aborted) throw new APIUserAbortError();
      now += ms;
    });
    await expect(
      makeClient(fetch).ask({ question: 'Deploy?' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(APIUserAbortError);
    expect(calls.map((c) => c.url.pathname)).toEqual([
      '/v1/ask',
      '/v1/ask/q1',
      '/v1/ask/q1/cancel',
    ]);
  });

  it('takes the question back when aborted while the create is in flight', async () => {
    const controller = new AbortController();
    const { fetch, calls } = mockFetch(
      (request) => {
        expect(request.signal ?? null).not.toBe(controller.signal);
        controller.abort();
        return jsonResponse(pending, 201);
      },
      jsonResponse({ ...pending, status: 'cancelled' }),
    );
    await expect(
      makeClient(fetch).ask({ question: 'Deploy?' }, { signal: controller.signal }),
    ).rejects.toBeInstanceOf(APIUserAbortError);
    expect(calls[1]!.url.pathname).toBe('/v1/ask/q1/cancel');
  });

  it('uses the overridable wait slice', async () => {
    const original = { ...askTiming };
    askTiming.waitSlice = 2;
    askTiming.minPollIntervalMs = 10;
    try {
      const { fetch, calls } = mockFetch(jsonResponse(pending, 201), jsonResponse(answered));
      await makeClient(fetch).ask({ question: 'Deploy?' });
      expect(jsonBody(calls[0])).toMatchObject({ wait: 0 });
      expect(calls[1]!.url.searchParams.get('wait')).toBe('2');
      expect(sleep.mock.calls.map(([ms]) => ms)).toEqual([10]);
    } finally {
      Object.assign(askTiming, original);
    }
  });
});
