import { path, type RequestOptions, type Transport } from '../core';
import type {
  Action,
  Webhook,
  WebhookCreateParams,
  WebhookHistory,
  WebhookHistoryParams,
  WebhookUpdateParams,
} from '../types';

export class Webhooks {
  constructor(private readonly transport: Transport) {}

  list(options?: RequestOptions): Promise<Webhook[]> {
    return this.transport.request({ method: 'GET', path: '/v1/webhooks' }, options);
  }

  get(tid: string, options?: RequestOptions): Promise<Webhook> {
    return this.transport.request({ method: 'GET', path: path`/v1/webhooks/${tid}` }, options);
  }

  create(params: WebhookCreateParams, options?: RequestOptions): Promise<Webhook> {
    return this.transport.request(
      { method: 'POST', path: '/v1/webhooks', json: withEncodedActions(params) },
      options,
    );
  }

  /** Omitted fields keep their current values. */
  update(tid: string, params: WebhookUpdateParams, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'PUT', path: path`/v1/webhooks/${tid}`, json: withEncodedActions(params) },
      options,
    );
  }

  delete(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/webhooks/${tid}` },
      options,
    );
  }

  /** Inbound requests received by the webhook, newest first. */
  history(
    tid: string,
    params: WebhookHistoryParams = {},
    options?: RequestOptions,
  ): Promise<WebhookHistory> {
    return this.transport.request(
      {
        method: 'GET',
        path: path`/v1/webhooks/${tid}/history`,
        query: { page: params.page, per: params.per, status: params.status },
      },
      options,
    );
  }
}

function withEncodedActions<T extends { actions?: Action[] | string }>(params: T) {
  const { actions } = params;
  return Array.isArray(actions) ? { ...params, actions: JSON.stringify(actions) } : params;
}
