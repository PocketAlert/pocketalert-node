import { describe, expect, it } from 'vitest';
import type { PocketAlert } from '../src';
import { jsonResponse, makeClient, mockFetch, success } from './helpers';

const application = {
  tid: 'a1',
  name: 'Production API',
  color: '#FF5733',
  default_level: 1,
  is_active: true,
  created_at: '04.01.2025 09:12:08',
};
const device = {
  tid: 'd1',
  serial_number: 'SN1',
  name: 'Work iPhone',
  is_active: true,
  created_at: '04.01.2025 09:12:08',
};
const webhook = {
  tid: 'w1',
  name: 'Grafana',
  url: 'grafana-alerts',
  application_tid: '',
  device_tid: '',
  message: '%title%: %message%',
  actions: '',
  created_at: '04.01.2025 09:12:08',
};
const scheduledMessage = {
  tid: 's1',
  title: 'T',
  message: 'M',
  priority: 0,
  status: 'pending',
  deliver_at: '01.10.2026 11:00:00',
  deliver_at_utc: '2026-10-01T09:00:00Z',
  tz: 'Europe/Berlin',
  application: '',
  device: '',
  created_at: '04.01.2025 09:12:08',
};
const history = {
  requests: [{ id: 1, method: 'POST', status: 'success', priority: null }],
  total: 1,
  page: 2,
  per: 10,
  retention_days: 7,
  webhook: { tid: 'w1', name: 'Grafana', url: 'grafana-alerts', is_active: true },
};
const apiKey = {
  tid: 'k1',
  name: 'ci',
  token: 'secret',
  is_active: true,
  created_at: '04.01.2025 09:12:08',
};

interface Case {
  name: string;
  call: (client: PocketAlert) => Promise<unknown>;
  method: string;
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  reply: Response;
  result: unknown;
}

const cases: Case[] = [
  {
    name: 'scheduledMessages.list',
    call: (c) => c.scheduledMessages.list({ status: 'all' }),
    method: 'GET',
    path: '/v1/messages/scheduled',
    query: { status: 'all' },
    reply: jsonResponse([scheduledMessage]),
    result: [scheduledMessage],
  },
  {
    name: 'scheduledMessages.cancel',
    call: (c) => c.scheduledMessages.cancel('s1'),
    method: 'DELETE',
    path: '/v1/messages/scheduled/s1',
    reply: jsonResponse({ message: 'Scheduled message canceled' }),
    result: undefined,
  },
  {
    name: 'applications.list',
    call: (c) => c.applications.list(),
    method: 'GET',
    path: '/v1/applications',
    reply: jsonResponse([application]),
    result: [application],
  },
  {
    name: 'applications.get',
    call: (c) => c.applications.get('a1'),
    method: 'GET',
    path: '/v1/applications/a1',
    reply: jsonResponse(application),
    result: application,
  },
  {
    name: 'applications.create',
    call: (c) =>
      c.applications.create({
        name: 'Production API',
        description: 'Alerts from prod',
        color: '#FF5733',
        icon: 'server',
        default_level: 1,
        is_active: true,
      }),
    method: 'POST',
    path: '/v1/applications',
    body: {
      name: 'Production API',
      description: 'Alerts from prod',
      color: '#FF5733',
      icon: 'server',
      default_level: 1,
      is_active: true,
    },
    reply: jsonResponse(application, 201),
    result: application,
  },
  {
    name: 'applications.update',
    call: (c) => c.applications.update('a1', { color: '#000000' }),
    method: 'PUT',
    path: '/v1/applications/a1',
    body: { color: '#000000' },
    reply: success(),
    result: undefined,
  },
  {
    name: 'applications.delete',
    call: (c) => c.applications.delete('a1'),
    method: 'DELETE',
    path: '/v1/applications/a1',
    reply: success(),
    result: undefined,
  },
  {
    name: 'devices.list',
    call: (c) => c.devices.list(),
    method: 'GET',
    path: '/v1/devices',
    reply: jsonResponse([device]),
    result: [device],
  },
  {
    name: 'devices.get',
    call: (c) => c.devices.get('d1'),
    method: 'GET',
    path: '/v1/devices/tid/d1',
    reply: jsonResponse(device),
    result: device,
  },
  {
    name: 'devices.update',
    call: (c) => c.devices.update('d1', { name: 'Old iPhone' }),
    method: 'PUT',
    path: '/v1/devices/d1',
    body: { name: 'Old iPhone' },
    reply: success(),
    result: undefined,
  },
  {
    name: 'devices.delete',
    call: (c) => c.devices.delete('d1'),
    method: 'DELETE',
    path: '/v1/devices/d1',
    reply: success(),
    result: undefined,
  },
  {
    name: 'webhooks.list',
    call: (c) => c.webhooks.list(),
    method: 'GET',
    path: '/v1/webhooks',
    reply: jsonResponse([webhook]),
    result: [webhook],
  },
  {
    name: 'webhooks.get',
    call: (c) => c.webhooks.get('w1'),
    method: 'GET',
    path: '/v1/webhooks/w1',
    reply: jsonResponse({ ...webhook, default_level: null, is_active: true }),
    result: { ...webhook, default_level: null, is_active: true },
  },
  {
    name: 'webhooks.create JSON-encodes an actions list',
    call: (c) =>
      c.webhooks.create({
        name: 'Grafana',
        message: '%title%: %message%',
        url: 'grafana-alerts',
        application_id: 'a1',
        device_id: 'all',
        default_level: 2,
        actions: [{ type: 'view', label: 'Open', value: '%ruleUrl%' }],
      }),
    method: 'POST',
    path: '/v1/webhooks',
    body: {
      name: 'Grafana',
      message: '%title%: %message%',
      url: 'grafana-alerts',
      application_id: 'a1',
      device_id: 'all',
      default_level: 2,
      actions: '[{"type":"view","label":"Open","value":"%ruleUrl%"}]',
    },
    reply: jsonResponse(webhook, 201),
    result: webhook,
  },
  {
    name: 'webhooks.update passes a pre-encoded actions string through',
    call: (c) =>
      c.webhooks.update('w1', {
        name: 'Grafana',
        message: '*',
        actions: '[]',
        is_active: false,
      }),
    method: 'PUT',
    path: '/v1/webhooks/w1',
    body: { name: 'Grafana', message: '*', actions: '[]', is_active: false },
    reply: success(),
    result: undefined,
  },
  {
    name: 'webhooks.delete',
    call: (c) => c.webhooks.delete('w1'),
    method: 'DELETE',
    path: '/v1/webhooks/w1',
    reply: success(),
    result: undefined,
  },
  {
    name: 'webhooks.history',
    call: (c) => c.webhooks.history('w1', { page: 2, per: 10, status: 'success' }),
    method: 'GET',
    path: '/v1/webhooks/w1/history',
    query: { page: '2', per: '10', status: 'success' },
    reply: jsonResponse(history),
    result: history,
  },
  {
    name: 'apiKeys.list',
    call: (c) => c.apiKeys.list(),
    method: 'GET',
    path: '/v1/apikeys',
    reply: jsonResponse([apiKey]),
    result: [apiKey],
  },
  {
    name: 'apiKeys.create',
    call: (c) => c.apiKeys.create({ name: 'ci' }),
    method: 'POST',
    path: '/v1/apikeys',
    body: { name: 'ci' },
    reply: jsonResponse({ tid: 'k1', name: 'ci', token: 'secret' }, 201),
    result: { tid: 'k1', name: 'ci', token: 'secret' },
  },
  {
    name: 'apiKeys.delete',
    call: (c) => c.apiKeys.delete('k1'),
    method: 'DELETE',
    path: '/v1/apikeys/k1',
    reply: success(),
    result: undefined,
  },
];

describe('resources', () => {
  it.each(cases)('$name', async ({ call, method, path, query, body, reply, result }) => {
    const { fetch, calls } = mockFetch(reply);
    const returned = await call(makeClient(fetch));

    expect(calls).toHaveLength(1);
    const request = calls[0]!;
    expect(request.method).toBe(method);
    expect(request.url.pathname).toBe(path);
    expect(Object.fromEntries(request.url.searchParams)).toEqual(query ?? {});
    if (body === undefined) {
      expect(request.body).toBeUndefined();
    } else {
      expect(request.headers.get('content-type')).toBe('application/json');
      expect(JSON.parse(request.body as string)).toEqual(body);
    }
    expect(returned).toEqual(result);
  });
});
