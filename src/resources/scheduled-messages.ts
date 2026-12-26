import { path, type RequestOptions, type Transport } from '../core';
import type { ScheduledMessage, ScheduledMessageListParams } from '../types';

export class ScheduledMessages {
  constructor(private readonly transport: Transport) {}

  /** Soonest first. Only `pending` messages unless `status` says otherwise. */
  list(
    params: ScheduledMessageListParams = {},
    options?: RequestOptions,
  ): Promise<ScheduledMessage[]> {
    return this.transport.request(
      { method: 'GET', path: '/v1/messages/scheduled', query: { status: params.status } },
      options,
    );
  }

  /** Throws `ConflictError` when the message was already sent or canceled. */
  cancel(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/messages/scheduled/${tid}` },
      options,
    );
  }
}
