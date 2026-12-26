import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { APIConnectionError, InternalServerError, NotFoundError, RateLimitError } from '../src';
import { backoffMs, clock, retryDelayMs } from '../src/core';
import { makeAPIError } from '../src/errors';
import { jsonResponse, makeClient, message, mockFetch } from './helpers';

const sent = {
  tid: 't1',
  title: 'T',
  message: 'M',
  priority: 0,
  created_at: '04.01.2025 09:12:08',
};

let sleep: MockInstance<typeof clock.sleep>;

beforeEach(() => {
  sleep = vi.spyOn(clock, 'sleep').mockResolvedValue(undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('retries', () => {
  it('retries a GET on 503 with backoff, then succeeds', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'unavailable' }, 503),
      jsonResponse([message]),
    );
    const result = await makeClient(fetch).devices.list();

    expect(result).toEqual([message]);
    expect(calls).toHaveLength(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    const delay = sleep.mock.calls[0]![0];
    expect(delay).toBeGreaterThanOrEqual(375);
    expect(delay).toBeLessThanOrEqual(625);
  });

  it('retries PUT and DELETE on network errors', async () => {
    const { fetch, calls } = mockFetch(
      new TypeError('fetch failed'),
      jsonResponse({ data: 'success' }),
      new TypeError('fetch failed'),
      jsonResponse({ data: 'success' }),
    );
    const client = makeClient(fetch);
    await client.devices.update('d1', { name: 'n' });
    await client.devices.delete('d1');

    expect(calls.map((c) => c.method)).toEqual(['PUT', 'PUT', 'DELETE', 'DELETE']);
  });

  it('gives up after maxRetries', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'e' }, 502),
      jsonResponse({ error: 'e' }, 502),
      jsonResponse({ error: 'e' }, 502),
    );
    await expect(makeClient(fetch).devices.list()).rejects.toBeInstanceOf(InternalServerError);
    expect(calls).toHaveLength(3);
  });

  it('respects a per-request maxRetries', async () => {
    const { fetch, calls } = mockFetch(jsonResponse({ error: 'e' }, 503));
    await expect(makeClient(fetch).devices.list({ maxRetries: 0 })).rejects.toBeInstanceOf(
      InternalServerError,
    );
    expect(calls).toHaveLength(1);
  });

  it('does not retry a POST on 503', async () => {
    const { fetch, calls } = mockFetch(jsonResponse({ error: 'unavailable' }, 503));
    await expect(
      makeClient(fetch).messages.send({ title: 'T', message: 'M' }),
    ).rejects.toBeInstanceOf(InternalServerError);

    expect(calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry a POST on a network error', async () => {
    const { fetch, calls } = mockFetch(new TypeError('fetch failed'));
    await expect(
      makeClient(fetch).messages.send({ title: 'T', message: 'M' }),
    ).rejects.toBeInstanceOf(APIConnectionError);
    expect(calls).toHaveLength(1);
  });

  it('retries a POST on 429 with Retry-After: 0, reusing the Idempotency-Key', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'slow down' }, 429, { 'Retry-After': '0' }),
      jsonResponse(sent, 201),
    );
    const result = await makeClient(fetch).messages.send({ title: 'T', message: 'M' });

    expect(result).toEqual(sent);
    expect(calls).toHaveLength(2);
    expect(sleep).toHaveBeenCalledWith(0, undefined);
    const keys = calls.map((c) => c.headers.get('idempotency-key'));
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBe(keys[0]);
  });

  it('retries a multipart POST on 429 with the same body', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'slow down' }, 429, { 'Retry-After': '1' }),
      jsonResponse(sent, 201),
    );
    await makeClient(fetch).messages.send({
      title: 'T',
      message: 'M',
      image: new Uint8Array([1, 2, 3]),
    });

    expect(sleep).toHaveBeenCalledWith(1000, undefined);
    expect(calls[1]!.body).toBe(calls[0]!.body);
  });

  it('does not retry a 429 with Retry-After: 3600', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ error: 'Daily message limit reached', limit: 50, used: 50 }, 429, {
        'Retry-After': '3600',
      }),
    );
    const error = await makeClient(fetch)
      .messages.send({ title: 'T', message: 'M' })
      .catch((e: unknown) => e);

    expect(error).toBeInstanceOf(RateLimitError);
    expect(error).toMatchObject({ retry_after: 3600, limit: 50, used: 50 });
    expect(calls).toHaveLength(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it('does not retry a 429 without Retry-After', async () => {
    const { fetch, calls } = mockFetch(jsonResponse({ error: 'slow down' }, 429));
    await expect(makeClient(fetch).devices.list()).rejects.toBeInstanceOf(RateLimitError);
    expect(calls).toHaveLength(1);
  });

  it('never retries a 500 "record not found"', async () => {
    const { fetch, calls } = mockFetch(jsonResponse({ error: 'record not found' }, 500));
    await expect(makeClient(fetch).devices.get('nope')).rejects.toBeInstanceOf(NotFoundError);
    expect(calls).toHaveLength(1);
  });

  it('uses Retry-After for retryable 5xx when it is short', async () => {
    const { fetch } = mockFetch(
      jsonResponse({ error: 'e' }, 503, { 'Retry-After': '2' }),
      jsonResponse([]),
    );
    await makeClient(fetch).devices.list();
    expect(sleep).toHaveBeenCalledWith(2000, undefined);
  });
});

describe('retryDelayMs', () => {
  const headers = (h: Record<string, string> = {}) => new Headers(h);
  const error = (status: number, body = '{}', h?: Record<string, string>) =>
    makeAPIError(status, body, headers(h));
  const half = () => 0.5;

  it('backs off exponentially with a cap', () => {
    expect([0, 1, 2, 3, 4, 5].map((attempt) => backoffMs(attempt, half))).toEqual([
      500, 1000, 2000, 4000, 8000, 8000,
    ]);
    expect(backoffMs(0, () => 0)).toBe(375);
    expect(backoffMs(0, () => 1)).toBe(625);
  });

  it('retries idempotent methods on 408/500/502/503/504 only', () => {
    for (const status of [408, 500, 502, 503, 504]) {
      expect(retryDelayMs('GET', error(status), 0, half)).toBe(500);
      expect(retryDelayMs('POST', error(status), 0, half)).toBeNull();
    }
    for (const status of [400, 401, 403, 404, 409, 422, 501]) {
      expect(retryDelayMs('GET', error(status), 0, half)).toBeNull();
    }
  });

  it('retries 429 only with a Retry-After of at most 60 seconds', () => {
    expect(retryDelayMs('POST', error(429, '{}', { 'Retry-After': '60' }), 0)).toBe(60_000);
    expect(retryDelayMs('POST', error(429, '{}', { 'Retry-After': '61' }), 0)).toBeNull();
    expect(retryDelayMs('GET', error(429), 0)).toBeNull();
  });
});
