import { vi } from 'vitest';
import { PocketAlert, type ClientOptions } from '../src';

export interface RecordedRequest {
  url: URL;
  method: string;
  headers: Headers;
  body: BodyInit | null | undefined;
  signal: AbortSignal | null | undefined;
}

type Reply = Response | Error | ((request: RecordedRequest) => Response | Promise<Response>);

export function mockFetch(...replies: Reply[]) {
  const calls: RecordedRequest[] = [];
  const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
    const request: RecordedRequest = {
      url: new URL(url),
      method: init.method ?? 'GET',
      headers: new Headers(init.headers),
      body: init.body,
      signal: init.signal,
    };
    calls.push(request);
    const reply = replies[calls.length - 1];
    if (reply === undefined) throw new Error(`Unexpected request #${calls.length}: ${url}`);
    if (reply instanceof Error) throw reply;
    return typeof reply === 'function' ? reply(request) : reply;
  });
  return { fetch, calls };
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

export const success = () => jsonResponse({ data: 'success' });

export function makeClient(fetch: ClientOptions['fetch'], options: ClientOptions = {}) {
  return new PocketAlert({ apiKey: 'test-key', baseURL: 'https://api.test', fetch, ...options });
}

export function jsonBody(request: RecordedRequest | undefined): unknown {
  if (typeof request?.body !== 'string') throw new Error('Request has no JSON body');
  return JSON.parse(request.body);
}

export const message = {
  tid: 'm1',
  title: 'Deploy finished',
  message: 'v1.4.2 is live',
  application: '',
  device: '',
  is_read: false,
  priority: 0,
  was_scheduled: false,
  created_at: '04.01.2025 09:12:08',
};
