import { path, type RequestOptions, type Transport } from '../core';
import type { ApiKey, ApiKeyCreateParams, ApiKeyCreated } from '../types';

export class ApiKeys {
  constructor(private readonly transport: Transport) {}

  list(options?: RequestOptions): Promise<ApiKey[]> {
    return this.transport.request({ method: 'GET', path: '/v1/apikeys' }, options);
  }

  create(params: ApiKeyCreateParams, options?: RequestOptions): Promise<ApiKeyCreated> {
    return this.transport.request({ method: 'POST', path: '/v1/apikeys', json: params }, options);
  }

  delete(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/apikeys/${tid}` },
      options,
    );
  }
}
