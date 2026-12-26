import { path, type RequestOptions, type Transport } from '../core';
import type { Application, ApplicationCreateParams, ApplicationUpdateParams } from '../types';

export class Applications {
  constructor(private readonly transport: Transport) {}

  list(options?: RequestOptions): Promise<Application[]> {
    return this.transport.request({ method: 'GET', path: '/v1/applications' }, options);
  }

  get(tid: string, options?: RequestOptions): Promise<Application> {
    return this.transport.request({ method: 'GET', path: path`/v1/applications/${tid}` }, options);
  }

  create(params: ApplicationCreateParams, options?: RequestOptions): Promise<Application> {
    return this.transport.request(
      { method: 'POST', path: '/v1/applications', json: params },
      options,
    );
  }

  update(tid: string, params: ApplicationUpdateParams, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'PUT', path: path`/v1/applications/${tid}`, json: params },
      options,
    );
  }

  delete(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/applications/${tid}` },
      options,
    );
  }
}
