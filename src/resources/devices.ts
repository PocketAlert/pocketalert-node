import { path, type RequestOptions, type Transport } from '../core';
import type { Device, DeviceUpdateParams } from '../types';

export class Devices {
  constructor(private readonly transport: Transport) {}

  list(options?: RequestOptions): Promise<Device[]> {
    return this.transport.request({ method: 'GET', path: '/v1/devices' }, options);
  }

  get(tid: string, options?: RequestOptions): Promise<Device> {
    return this.transport.request({ method: 'GET', path: path`/v1/devices/tid/${tid}` }, options);
  }

  update(tid: string, params: DeviceUpdateParams, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'PUT', path: path`/v1/devices/${tid}`, json: params },
      options,
    );
  }

  delete(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/devices/${tid}` },
      options,
    );
  }
}
