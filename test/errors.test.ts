import { describe, expect, it } from 'vitest';
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  ConflictError,
  InternalServerError,
  NotFoundError,
  PermissionDeniedError,
  PocketAlertError,
  RateLimitError,
  UnprocessableEntityError,
} from '../src';
import { jsonResponse, makeClient, mockFetch } from './helpers';

async function errorFor(reply: Response): Promise<unknown> {
  const { fetch } = mockFetch(reply);
  return makeClient(fetch, { maxRetries: 0 })
    .devices.list()
    .then(
      () => {
        throw new Error('expected the request to fail');
      },
      (error: unknown) => error,
    );
}

describe('error mapping', () => {
  it.each([
    [400, BadRequestError],
    [401, AuthenticationError],
    [403, PermissionDeniedError],
    [404, NotFoundError],
    [409, ConflictError],
    [422, UnprocessableEntityError],
    [429, RateLimitError],
    [500, InternalServerError],
    [502, InternalServerError],
    [503, InternalServerError],
    [418, APIError],
  ] as const)('%i -> %o', async (status, ErrorClass) => {
    const error = await errorFor(jsonResponse({ error: `failed with ${status}` }, status));

    expect(error).toBeInstanceOf(ErrorClass);
    expect(error).toBeInstanceOf(APIError);
    expect(error).toBeInstanceOf(PocketAlertError);
    expect(error).toMatchObject({ status, message: `failed with ${status}` });
    expect((error as Error).name).toBe(ErrorClass.name);
  });

  it('maps 500 "record not found" to NotFoundError', async () => {
    const error = await errorFor(jsonResponse({ error: 'record not found' }, 500));

    expect(error).toBeInstanceOf(NotFoundError);
    expect(error).toMatchObject({ status: 500, message: 'record not found' });
  });

  it('keeps other 500s as InternalServerError', async () => {
    const error = await errorFor(jsonResponse({ error: 'record not found in cache' }, 500));
    expect(error).toBeInstanceOf(InternalServerError);
  });

  it('exposes body and headers', async () => {
    const error = (await errorFor(
      jsonResponse({ error: 'bad', details: 'title missing' }, 400, { 'X-Request-Id': 'r1' }),
    )) as APIError;

    expect(error.body).toEqual({ error: 'bad', details: 'title missing' });
    expect(error.headers.get('x-request-id')).toBe('r1');
  });

  it('falls back to the raw body, then the status text', async () => {
    const plain = await errorFor(new Response('upstream exploded', { status: 502 }));
    const empty = await errorFor(new Response(null, { status: 503, statusText: 'Unavailable' }));

    expect(plain).toMatchObject({ message: 'upstream exploded', body: 'upstream exploded' });
    expect(empty).toMatchObject({ message: 'Unavailable' });
  });

  it('parses 429 daily-limit fields and Retry-After', async () => {
    const error = await errorFor(
      jsonResponse(
        {
          error: 'Daily message limit reached (50/50).',
          limit: 50,
          used: 50,
          resets_at: '2026-09-25T00:00:00Z',
          upgrade_url: 'https://pocketalert.app/pricing',
        },
        429,
        { 'Retry-After': '7200' },
      ),
    );

    expect(error).toBeInstanceOf(RateLimitError);
    expect(error).toMatchObject({
      limit: 50,
      used: 50,
      resets_at: '2026-09-25T00:00:00Z',
      retry_after: 7200,
    });
  });

  it('leaves 429 fields null when absent', async () => {
    const error = await errorFor(jsonResponse({ error: 'slow down' }, 429));
    expect(error).toMatchObject({ limit: null, used: null, resets_at: null, retry_after: null });
  });

  it('wraps network failures in APIConnectionError', async () => {
    const { fetch } = mockFetch(new TypeError('fetch failed'));
    const error = await makeClient(fetch, { maxRetries: 0 })
      .devices.list()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(APIConnectionError);
    expect(error).not.toBeInstanceOf(APIConnectionTimeoutError);
    expect((error as Error).cause).toBeInstanceOf(TypeError);
  });

  it('raises APIConnectionTimeoutError when an attempt exceeds the timeout', async () => {
    const hang = (_url: string, init: RequestInit = {}) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const error = await makeClient(hang, { timeout: 20, maxRetries: 0 })
      .devices.list()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(APIConnectionTimeoutError);
    expect(error).toBeInstanceOf(APIConnectionError);
  });

  it('honours a per-request timeout', async () => {
    const hang = (_url: string, init: RequestInit = {}) =>
      new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const error = await makeClient(hang, { maxRetries: 0 })
      .devices.list({ timeout: 20 })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(APIConnectionTimeoutError);
  });

  it('raises APIUserAbortError when the caller aborts', async () => {
    const controller = new AbortController();
    let calls = 0;
    const hang = (_url: string, init: RequestInit = {}) => {
      calls++;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        controller.abort();
      });
    };
    const error = await makeClient(hang)
      .devices.list({ signal: controller.signal })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(APIUserAbortError);
    expect(calls).toBe(1);
  });

  it('rejects an invalid JSON success body', async () => {
    const error = await makeClient(mockFetch(new Response('<html>', { status: 200 })).fetch)
      .devices.list()
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(PocketAlertError);
    expect((error as Error).message).toMatch(/Invalid JSON/);
  });
});
