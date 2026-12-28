import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  isScheduled,
  PocketAlertError,
  type Level,
  type Message,
  type MessageSendResult,
  type ScheduledMessageCreated,
  type SentMessage,
} from '../src';
import { jsonBody, jsonResponse, makeClient, message, mockFetch, success } from './helpers';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

const sent = {
  tid: 'zvtfxzk55fpqugz7ueslmse2a',
  title: 'Deploy finished',
  message: 'v1.4.2 is live',
  priority: 1,
  created_at: '04.01.2025 09:12:08',
};

const scheduled = {
  tid: 's1',
  scheduled: true,
  status: 'pending',
  title: 'Standup',
  message: 'In 5 minutes',
  priority: 0,
  deliver_at: '01.10.2026 11:00:00',
  deliver_at_utc: '2026-10-01T09:00:00Z',
  tz: 'Europe/Berlin',
};

describe('messages.send', () => {
  it('maps every param into the JSON body', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201));
    const result = await makeClient(fetch).messages.send({
      title: 'Deploy finished',
      message: 'v1.4.2 is live',
      application_id: 'app1',
      device_id: 'all',
      level: 'high',
      actions: [{ type: 'view', label: 'Open', value: 'https://status.example.com' }],
      send_at: '2026-10-01 09:00',
      image: 'https://example.com/chart.png',
    });

    const request = calls[0]!;
    expect(request.method).toBe('POST');
    expect(request.url.href).toBe('https://api.test/v1/messages');
    expect(request.headers.get('content-type')).toBe('application/json');
    expect(jsonBody(request)).toEqual({
      title: 'Deploy finished',
      message: 'v1.4.2 is live',
      application_id: 'app1',
      device_id: 'all',
      level: 'high',
      actions: [{ type: 'view', label: 'Open', value: 'https://status.example.com' }],
      send_at: '2026-10-01 09:00',
      image: 'https://example.com/chart.png',
    });
    expect(result).toEqual(sent);
  });

  it('omits unset params', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201));
    await makeClient(fetch).messages.send({ title: 'T', message: 'M' });

    expect(jsonBody(calls[0])).toEqual({ title: 'T', message: 'M' });
  });

  it('sends integer levels as numbers', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201));
    await makeClient(fetch).messages.send({ title: 'T', message: 'M', level: -2 });

    expect(jsonBody(calls[0])).toMatchObject({ level: -2 });
  });

  it('converts a Date send_at to RFC 3339', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(scheduled, 201));
    await makeClient(fetch).messages.send({
      title: 'T',
      message: 'M',
      send_at: new Date(Date.UTC(2026, 9, 1, 9, 0, 0)),
    });

    expect(jsonBody(calls[0])).toMatchObject({ send_at: '2026-10-01T09:00:00Z' });
  });

  it('keeps milliseconds of a Date send_at when present', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(scheduled, 201));
    await makeClient(fetch).messages.send({
      title: 'T',
      message: 'M',
      send_at: new Date(Date.UTC(2026, 9, 1, 9, 0, 0, 250)),
    });

    expect(jsonBody(calls[0])).toMatchObject({ send_at: '2026-10-01T09:00:00.250Z' });
  });

  it('passes Unix seconds and strings through as send_at', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(scheduled, 201), jsonResponse(scheduled, 201));
    const client = makeClient(fetch);
    await client.messages.send({ title: 'T', message: 'M', send_at: 1790845200 });
    await client.messages.send({ title: 'T', message: 'M', send_at: '2026-10-01T11:00:00+02:00' });

    expect(jsonBody(calls[0])).toMatchObject({ send_at: 1790845200 });
    expect(jsonBody(calls[1])).toMatchObject({ send_at: '2026-10-01T11:00:00+02:00' });
  });

  it('sends delay as a string, including integer seconds', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(scheduled, 201), jsonResponse(scheduled, 201));
    const client = makeClient(fetch);
    await client.messages.send({ title: 'T', message: 'M', delay: 1800 });
    await client.messages.send({ title: 'T', message: 'M', delay: '2h' });

    expect(jsonBody(calls[0])).toMatchObject({ delay: '1800' });
    expect(jsonBody(calls[1])).toMatchObject({ delay: '2h' });
  });

  it('generates a UUID v4 Idempotency-Key per call', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201), jsonResponse(sent, 201));
    const client = makeClient(fetch);
    await client.messages.send({ title: 'T', message: 'M' });
    await client.messages.send({ title: 'T', message: 'M' });

    const first = calls[0]!.headers.get('idempotency-key');
    const second = calls[1]!.headers.get('idempotency-key');
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).not.toBe(first);
  });

  it('uses a caller-supplied Idempotency-Key', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201));
    await makeClient(fetch).messages.send(
      { title: 'T', message: 'M' },
      { idempotencyKey: 'order-42' },
    );

    expect(calls[0]!.headers.get('idempotency-key')).toBe('order-42');
  });

  it('builds a multipart request for a binary image', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(sent, 201));
    await makeClient(fetch).messages.send({
      title: 'CPU',
      message: 'Load is high',
      application_id: 'app1',
      level: 2,
      actions: [{ type: 'copy', label: 'Copy host', value: 'web-1' }],
      send_at: 1790845200,
      image: PNG,
    });

    const request = calls[0]!;
    expect(request.body).toBeInstanceOf(FormData);
    // fetch must set the multipart Content-Type itself so the boundary is included.
    expect(request.headers.has('content-type')).toBe(false);
    const form = request.body as FormData;
    expect(form.get('title')).toBe('CPU');
    expect(form.get('message')).toBe('Load is high');
    expect(form.get('application_id')).toBe('app1');
    expect(form.get('level')).toBe('2');
    expect(form.get('send_at')).toBe('1790845200');
    expect(JSON.parse(form.get('actions') as string)).toEqual([
      { type: 'copy', label: 'Copy host', value: 'web-1' },
    ]);
    expect(form.has('device_id')).toBe(false);

    const file = form.get('image') as File;
    expect(file).toBeInstanceOf(Blob);
    expect(file.name).toBe('image.png');
    expect(file.type).toBe('image/png');
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(PNG);
  });

  it('derives the upload name from ArrayBuffer contents, a Blob type or a File name', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse(sent, 201),
      jsonResponse(sent, 201),
      jsonResponse(sent, 201),
      jsonResponse(sent, 201),
    );
    const client = makeClient(fetch);
    await client.messages.send({ title: 'T', message: 'M', image: JPEG.buffer });
    await client.messages.send({
      title: 'T',
      message: 'M',
      image: new Blob([PNG], { type: 'image/webp' }),
    });
    await client.messages.send({
      title: 'T',
      message: 'M',
      image: new File([PNG], 'chart.png', { type: 'image/png' }),
    });
    await client.messages.send({
      title: 'T',
      message: 'M',
      image: PNG,
      imageFilename: 'custom.png',
    });

    const names = calls.map((call) => ((call.body as FormData).get('image') as File).name);
    expect(names).toEqual(['image.jpg', 'image.webp', 'chart.png', 'custom.png']);
    expect(((calls[0]!.body as FormData).get('image') as File).type).toBe('image/jpeg');
  });

  it('narrows the result with isScheduled', async () => {
    const { fetch } = mockFetch(jsonResponse(sent, 201), jsonResponse(scheduled, 201));
    const client = makeClient(fetch);
    const now: MessageSendResult = await client.messages.send({ title: 'T', message: 'M' });
    const later = await client.messages.send({ title: 'T', message: 'M', delay: '30m' });

    expect(isScheduled(now)).toBe(false);
    expect(isScheduled(later)).toBe(true);
    if (isScheduled(later)) expect(later.deliver_at_utc).toBe('2026-10-01T09:00:00Z');
  });

  it('narrows the union on result.scheduled and types levels strictly', () => {
    const narrow = (result: MessageSendResult) => {
      if (result.scheduled) expectTypeOf(result).toEqualTypeOf<ScheduledMessageCreated>();
      else expectTypeOf(result).toEqualTypeOf<SentMessage>();
    };
    expect(narrow).toBeTypeOf('function');
    expectTypeOf<'critical'>().toExtend<Level>();
    expectTypeOf<-2>().toExtend<Level>();
    expectTypeOf<3>().not.toExtend<Level>();
    expectTypeOf<'urgent'>().not.toExtend<Level>();
  });

  it('ignores unknown response fields', async () => {
    const { fetch } = mockFetch(jsonResponse({ ...sent, brand_new_field: { nested: true } }, 201));
    const result = await makeClient(fetch).messages.send({ title: 'T', message: 'M' });

    expect(result.tid).toBe(sent.tid);
    expect(result.priority).toBe(1);
  });
});

describe('messages.list / iterate', () => {
  it('maps list params to query parameters', async () => {
    const page = { data: [message], meta: { total: 1, has_more: false, next_offset: 1 } };
    const { fetch, calls } = mockFetch(jsonResponse(page));
    const result = await makeClient(fetch).messages.list({
      offset: 20,
      size: 10,
      sort: 'asc',
      device_id: 'dev1',
    });

    const url = calls[0]!.url;
    expect(calls[0]!.method).toBe('GET');
    expect(url.pathname).toBe('/v2/messages');
    expect(Object.fromEntries(url.searchParams)).toEqual({
      offset: '20',
      size: '10',
      sort: 'asc',
      tid: 'dev1',
    });
    expect(result).toEqual(page);
  });

  it('sends no query string without params', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ data: [], meta: { total: 0, has_more: false, next_offset: 0 } }),
    );
    await makeClient(fetch).messages.list();

    expect(calls[0]!.url.href).toBe('https://api.test/v2/messages');
  });

  it('auto-pages across pages following next_offset', async () => {
    const m = (tid: string): Message => ({ ...message, tid }) as Message;
    const { fetch, calls } = mockFetch(
      jsonResponse({ data: [m('a'), m('b')], meta: { total: 3, has_more: true, next_offset: 2 } }),
      jsonResponse({ data: [m('c')], meta: { total: 3, has_more: false, next_offset: 3 } }),
    );

    const tids: string[] = [];
    for await (const item of makeClient(fetch).messages.iterate({ size: 2, device_id: 'd1' })) {
      tids.push(item.tid);
    }

    expect(tids).toEqual(['a', 'b', 'c']);
    expect(calls.map((c) => c.url.searchParams.get('offset'))).toEqual(['0', '2']);
    expect(calls.every((c) => c.url.searchParams.get('size') === '2')).toBe(true);
    expect(calls.every((c) => c.url.searchParams.get('tid') === 'd1')).toBe(true);
  });

  it('stops when the cursor does not advance', async () => {
    const { fetch, calls } = mockFetch(
      jsonResponse({ data: [message], meta: { total: 9, has_more: true, next_offset: 0 } }),
    );
    const items = [];
    for await (const item of makeClient(fetch).messages.iterate()) items.push(item);

    expect(items).toHaveLength(1);
    expect(calls).toHaveLength(1);
  });
});

describe('other message endpoints', () => {
  it('get fetches one message', async () => {
    const { fetch, calls } = mockFetch(jsonResponse(message));
    const result = await makeClient(fetch).messages.get('m/1');

    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url.pathname).toBe('/v1/messages/m%2F1');
    expect(result).toEqual(message);
  });

  it('delete, markRead and markAllRead resolve to undefined', async () => {
    const { fetch, calls } = mockFetch(success(), success(), success());
    const client = makeClient(fetch);

    await expect(client.messages.delete('m1')).resolves.toBeUndefined();
    await expect(client.messages.markRead('m1')).resolves.toBeUndefined();
    await expect(client.messages.markAllRead()).resolves.toBeUndefined();

    expect(calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'DELETE /v1/messages/m1',
      'PUT /v1/messages/m1',
      'PUT /v1/messages/read-all',
    ]);
    expect(jsonBody(calls[1])).toEqual({ is_read: true });
    expect(calls[0]!.body).toBeUndefined();
  });

  it('stats and usage', async () => {
    const usage = {
      used: 3,
      limit: null,
      unlimited: true,
      rejected: 0,
      resets_at: '2026-09-25T00:00:00Z',
    };
    const { fetch, calls } = mockFetch(
      jsonResponse([{ date: '2026-09-20', count: 42 }]),
      jsonResponse(usage),
    );
    const client = makeClient(fetch);

    expect(await client.messages.stats()).toEqual([{ date: '2026-09-20', count: 42 }]);
    expect(await client.messages.usage()).toEqual(usage);
    expect(calls.map((c) => c.url.pathname)).toEqual(['/v1/messages/stat', '/v1/messages/usage']);
  });

  it.each(['bulk', 'bulk/'])(
    'refuses to delete %j, which would delete every message',
    async (tid) => {
      const { fetch, calls } = mockFetch(success());

      await expect(makeClient(fetch).messages.delete(tid)).rejects.toThrow(PocketAlertError);
      expect(calls).toHaveLength(0);
    },
  );

  it.each(['', '.', '..'])('refuses the id %j, which would address the collection', async (tid) => {
    const { fetch, calls } = mockFetch(success());

    await expect(makeClient(fetch).messages.delete(tid)).rejects.toThrow(PocketAlertError);
    expect(calls).toHaveLength(0);
  });
});
