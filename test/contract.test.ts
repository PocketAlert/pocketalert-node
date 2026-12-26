import { describe, expect, it } from 'vitest';
import { PocketAlert } from '../src';

const PRISM_URL = process.env.PRISM_URL;
const TID = 'qm47b9pzxzxgqm47b9pzxzxgq';
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

// Prism runs with --errors, so any request that violates the spec fails with 4xx/5xx.
describe.skipIf(!PRISM_URL)('contract: every SDK method against the Prism mock', () => {
  const client = new PocketAlert({
    apiKey: 'contract-test-key',
    baseURL: PRISM_URL,
    maxRetries: 0,
  });

  const expectObject = (value: unknown) => expect(value).toBeTypeOf('object');

  it('authenticates with a bearer token', async () => {
    const bearer = new PocketAlert({
      bearerToken: 'eyJhbGciOiJIUzI1NiJ9.e30.sig',
      baseURL: PRISM_URL,
    });
    expect(Array.isArray(await bearer.devices.list())).toBe(true);
  });

  describe('messages', () => {
    it('send (JSON, every param)', async () => {
      const result = await client.messages.send({
        title: 'Deploy finished',
        message: 'v1.4.2 is live',
        application_id: TID,
        device_id: 'all',
        level: 'high',
        actions: [
          { type: 'view', label: 'Open', value: 'https://status.example.com' },
          { type: 'copy', label: 'Copy', value: 'v1.4.2' },
        ],
        send_at: new Date(Date.now() + 3_600_000),
        image: 'https://example.com/chart.png',
      });
      expect(result.tid).toBeTypeOf('string');
    });

    it('send (integer level, Unix send_at)', async () => {
      const result = await client.messages.send({
        title: 'T',
        message: 'M',
        level: -1,
        send_at: Math.floor(Date.now() / 1000) + 600,
      });
      expect(result.tid).toBeTypeOf('string');
    });

    it('send (delay in seconds)', async () => {
      const result = await client.messages.send({ title: 'T', message: 'M', delay: 1800 });
      expect(result.tid).toBeTypeOf('string');
    });

    it('send (multipart binary image)', async () => {
      const result = await client.messages.send({
        title: 'CPU',
        message: 'Load is high',
        level: 2,
        actions: [{ type: 'copy', label: 'Copy host', value: 'web-1' }],
        delay: '30m',
        image: PNG,
      });
      expect(result.tid).toBeTypeOf('string');
    });

    it('list', async () => {
      const page = await client.messages.list({ offset: 0, size: 10, sort: 'asc', device_id: TID });
      expect(Array.isArray(page.data)).toBe(true);
      expect(page.meta.total).toBeTypeOf('number');
    });

    it('iterate', async () => {
      for await (const item of client.messages.iterate({ size: 5 })) {
        expect(item.tid).toBeTypeOf('string');
        break;
      }
    });

    it('get', async () => {
      expect((await client.messages.get(TID)).tid).toBeTypeOf('string');
    });

    it('delete', async () => {
      await expect(client.messages.delete(TID)).resolves.toBeUndefined();
    });

    it('markRead', async () => {
      await expect(client.messages.markRead(TID)).resolves.toBeUndefined();
    });

    it('markAllRead', async () => {
      await expect(client.messages.markAllRead()).resolves.toBeUndefined();
    });

    it('stats', async () => {
      expect(Array.isArray(await client.messages.stats())).toBe(true);
    });

    it('usage', async () => {
      expect((await client.messages.usage()).used).toBeTypeOf('number');
    });
  });

  describe('scheduledMessages', () => {
    it('list', async () => {
      expect(Array.isArray(await client.scheduledMessages.list({ status: 'all' }))).toBe(true);
    });

    it('cancel', async () => {
      await expect(client.scheduledMessages.cancel(TID)).resolves.toBeUndefined();
    });
  });

  describe('applications', () => {
    it('list', async () => {
      expect(Array.isArray(await client.applications.list())).toBe(true);
    });

    it('get', async () => {
      expectObject(await client.applications.get(TID));
    });

    it('create', async () => {
      const app = await client.applications.create({
        name: 'Production API',
        description: 'Alerts from prod',
        color: '#FF5733',
        icon: 'server',
        default_level: 1,
        is_active: true,
      });
      expect(app.tid).toBeTypeOf('string');
    });

    it('update', async () => {
      await expect(
        client.applications.update(TID, { name: 'Renamed', default_level: -2 }),
      ).resolves.toBeUndefined();
    });

    it('delete', async () => {
      await expect(client.applications.delete(TID)).resolves.toBeUndefined();
    });
  });

  describe('devices', () => {
    it('list', async () => {
      expect(Array.isArray(await client.devices.list())).toBe(true);
    });

    it('get', async () => {
      expectObject(await client.devices.get(TID));
    });

    it('update', async () => {
      await expect(client.devices.update(TID, { name: 'Work iPhone' })).resolves.toBeUndefined();
    });

    it('delete', async () => {
      await expect(client.devices.delete(TID)).resolves.toBeUndefined();
    });
  });

  describe('webhooks', () => {
    it('list', async () => {
      expect(Array.isArray(await client.webhooks.list())).toBe(true);
    });

    it('get', async () => {
      expectObject(await client.webhooks.get(TID));
    });

    it('create', async () => {
      const webhook = await client.webhooks.create({
        name: 'Grafana',
        message: '%title%: %message%',
        url: 'grafana-alerts',
        application_id: TID,
        device_id: 'all',
        default_level: 1,
        actions: [{ type: 'view', label: 'Open', value: '%ruleUrl%' }],
      });
      expect(webhook.tid).toBeTypeOf('string');
    });

    it('update', async () => {
      await expect(
        client.webhooks.update(TID, {
          name: 'Grafana',
          message: '*',
          url: 'grafana-alerts',
          application_id: TID,
          device_id: TID,
          actions: '[]',
          is_active: true,
        }),
      ).resolves.toBeUndefined();
    });

    it('delete', async () => {
      await expect(client.webhooks.delete(TID)).resolves.toBeUndefined();
    });

    it('history', async () => {
      const history = await client.webhooks.history(TID, { page: 1, per: 50, status: 'error' });
      expect(Array.isArray(history.requests)).toBe(true);
    });
  });

  describe('questions', () => {
    it('create (every param)', async () => {
      const question = await client.questions.create({
        question: 'Deploy v1.4.2 to production?',
        title: 'Release',
        details: 'Changelog: https://example.com/changelog',
        options: ['Ship it', { id: 'stop', label: 'Stop', auth: true, destructive: true }],
        allow_text: true,
        text_placeholder: 'Reason',
        default_answer: 'stop',
        timeout: 600,
        wait: 5,
        application_id: TID,
        device_id: 'all',
        level: 'high',
        callback_url: 'https://example.com/approvals',
      });
      expect(question.tid).toBeTypeOf('string');
    });

    it('get (with wait)', async () => {
      expect((await client.questions.get(TID, { wait: 25 })).status).toBeTypeOf('string');
    });

    it('list', async () => {
      expect(Array.isArray(await client.questions.list({ status: 'pending' }))).toBe(true);
    });

    it('cancel', async () => {
      expect((await client.questions.cancel(TID)).tid).toBeTypeOf('string');
    });

    it('ask', async () => {
      const question = await client.ask({ question: 'Deploy?', timeout: 60, level: 1 });
      expect(question.tid).toBeTypeOf('string');
    });
  });

  describe('apiKeys', () => {
    it('list', async () => {
      expect(Array.isArray(await client.apiKeys.list())).toBe(true);
    });

    it('create', async () => {
      expect((await client.apiKeys.create({ name: 'ci-agent' })).token).toBeTypeOf('string');
    });

    it('delete', async () => {
      await expect(client.apiKeys.delete(TID)).resolves.toBeUndefined();
    });
  });
});
