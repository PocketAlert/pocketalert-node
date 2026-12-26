import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import DefaultExport, { PocketAlert, PocketAlertError, VERSION } from '../src';
import { makeClient, mockFetch, success } from './helpers';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('PocketAlert client', () => {
  it('is both the default and a named export', () => {
    expect(DefaultExport).toBe(PocketAlert);
  });

  it('sends the API key as the Token header', async () => {
    const { fetch, calls } = mockFetch(success());
    await makeClient(fetch, { apiKey: 'key-123' }).messages.markAllRead();

    expect(calls[0]!.headers.get('token')).toBe('key-123');
    expect(calls[0]!.headers.has('authorization')).toBe(false);
  });

  it('sends a bearer token as Authorization: Bearer', async () => {
    vi.stubEnv('POCKETALERT_API_KEY', 'env-key');
    const { fetch, calls } = mockFetch(success());
    const client = new PocketAlert({ bearerToken: 'jwt-abc', baseURL: 'https://api.test', fetch });
    await client.messages.markAllRead();

    expect(calls[0]!.headers.get('authorization')).toBe('Bearer jwt-abc');
    expect(calls[0]!.headers.has('token')).toBe(false);
  });

  it('sends Accept and a versioned User-Agent', async () => {
    const { fetch, calls } = mockFetch(success());
    await makeClient(fetch).messages.markAllRead();

    expect(calls[0]!.headers.get('accept')).toBe('application/json');
    expect(calls[0]!.headers.get('user-agent')).toBe(`pocketalert-node/${VERSION}`);
  });

  it('falls back to POCKETALERT_API_KEY and POCKETALERT_BASE_URL', async () => {
    vi.stubEnv('POCKETALERT_API_KEY', 'env-key');
    vi.stubEnv('POCKETALERT_BASE_URL', 'https://staging.test/');
    const { fetch, calls } = mockFetch(success());
    const client = new PocketAlert({ fetch });
    await client.messages.markAllRead();

    expect(client.baseURL).toBe('https://staging.test');
    expect(calls[0]!.url.href).toBe('https://staging.test/v1/messages/read-all');
    expect(calls[0]!.headers.get('token')).toBe('env-key');
  });

  it('prefers explicit options over the environment', async () => {
    vi.stubEnv('POCKETALERT_API_KEY', 'env-key');
    vi.stubEnv('POCKETALERT_BASE_URL', 'https://staging.test');
    const { fetch, calls } = mockFetch(success());
    await new PocketAlert({
      apiKey: 'explicit',
      baseURL: 'https://explicit.test',
      fetch,
    }).messages.markAllRead();

    expect(calls[0]!.url.origin).toBe('https://explicit.test');
    expect(calls[0]!.headers.get('token')).toBe('explicit');
  });

  it('defaults to the production base URL', () => {
    vi.stubEnv('POCKETALERT_BASE_URL', '');
    expect(new PocketAlert({ apiKey: 'k' }).baseURL).toBe('https://api.pocketalert.app');
  });

  it('strips trailing slashes from the base URL', () => {
    expect(new PocketAlert({ apiKey: 'k', baseURL: 'https://api.test///' }).baseURL).toBe(
      'https://api.test',
    );
  });

  it('fails fast without credentials', () => {
    vi.stubEnv('POCKETALERT_API_KEY', '');
    expect(() => new PocketAlert()).toThrow(PocketAlertError);
    expect(() => new PocketAlert({ apiKey: '' })).toThrow(/Missing credentials/);
  });

  it('applies defaults for timeout and retries', () => {
    const client = new PocketAlert({ apiKey: 'k' });
    expect(client.timeout).toBe(30_000);
    expect(client.maxRetries).toBe(2);
  });

  it('merges default headers and per-request headers', async () => {
    const { fetch, calls } = mockFetch(success());
    const client = makeClient(fetch, { defaultHeaders: { 'X-Team': 'ops', 'X-Env': 'prod' } });
    await client.messages.markAllRead({ headers: { 'X-Env': 'staging' } });

    expect(calls[0]!.headers.get('x-team')).toBe('ops');
    expect(calls[0]!.headers.get('x-env')).toBe('staging');
  });

  it('keeps VERSION in sync with package.json', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(VERSION).toBe(pkg.version);
  });
});
