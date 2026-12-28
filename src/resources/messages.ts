import { path, type RequestOptions, type Transport } from '../core';
import { PocketAlertError } from '../errors';
import type {
  Message,
  MessageListParams,
  MessagePage,
  MessageSendParams,
  MessageSendResult,
  MessageStat,
  MessageUsage,
  ScheduledMessageCreated,
} from '../types';
import { toUploadFile } from '../uploads';

export function isScheduled(result: MessageSendResult): result is ScheduledMessageCreated {
  return result.scheduled === true;
}

export class Messages {
  constructor(private readonly transport: Transport) {}

  /**
   * Sends a push notification, or schedules it when `send_at`/`delay` is in the future.
   * An `Idempotency-Key` is generated per call (and reused across retries) unless one is given.
   */
  send(params: MessageSendParams, options: RequestOptions = {}): Promise<MessageSendResult> {
    const requestOptions: RequestOptions = {
      ...options,
      idempotencyKey: options.idempotencyKey ?? crypto.randomUUID(),
    };
    const { image, imageFilename, ...rest } = params;
    const fields: Record<string, unknown> = {
      ...rest,
      send_at: formatSendAt(rest.send_at),
      delay: rest.delay === undefined || rest.delay === null ? undefined : String(rest.delay),
    };

    if (image === undefined || image === null || typeof image === 'string') {
      return this.transport.request(
        { method: 'POST', path: '/v1/messages', json: { ...fields, image: image ?? undefined } },
        requestOptions,
      );
    }

    const form = new FormData();
    for (const [name, value] of Object.entries(fields)) {
      if (value === undefined || value === null) continue;
      form.append(name, formValue(value));
    }
    const file = toUploadFile(image, imageFilename);
    form.append('image', file.blob, file.filename);
    return this.transport.request({ method: 'POST', path: '/v1/messages', form }, requestOptions);
  }

  /** One page of messages, newest first by default. */
  list(params: MessageListParams = {}, options?: RequestOptions): Promise<MessagePage> {
    return this.transport.request(
      {
        method: 'GET',
        path: '/v2/messages',
        query: {
          offset: params.offset,
          size: params.size,
          sort: params.sort,
          tid: params.device_id,
        },
      },
      options,
    );
  }

  /** Every message across pages: `for await (const message of client.messages.iterate()) {}`. */
  async *iterate(
    params: MessageListParams = {},
    options?: RequestOptions,
  ): AsyncGenerator<Message, void, undefined> {
    let offset = params.offset ?? 0;
    for (;;) {
      const page = await this.list({ ...params, offset }, options);
      yield* page.data;
      const { has_more, next_offset } = page.meta;
      // Stop if the cursor does not advance, so a misreporting server cannot cause an endless loop.
      if (!has_more || page.data.length === 0 || next_offset <= offset) return;
      offset = next_offset;
    }
  }

  /** Reading a message marks it as read on the server. */
  get(tid: string, options?: RequestOptions): Promise<Message> {
    return this.transport.request({ method: 'GET', path: path`/v1/messages/${tid}` }, options);
  }

  async delete(tid: string, options?: RequestOptions): Promise<void> {
    // DELETE /v1/messages/bulk deletes every message on the account, and the server redirects
    // the same path with a slash at the end to it.
    if (tid.split('/').some((part) => part.trim() === 'bulk')) {
      throw new PocketAlertError('"bulk" is not a message id');
    }
    return this.transport.requestVoid(
      { method: 'DELETE', path: path`/v1/messages/${tid}` },
      options,
    );
  }

  markRead(tid: string, options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid(
      { method: 'PUT', path: path`/v1/messages/${tid}`, json: { is_read: true } },
      options,
    );
  }

  markAllRead(options?: RequestOptions): Promise<void> {
    return this.transport.requestVoid({ method: 'PUT', path: '/v1/messages/read-all' }, options);
  }

  /** Message counts per day in the account timezone. */
  stats(options?: RequestOptions): Promise<MessageStat[]> {
    return this.transport.request({ method: 'GET', path: '/v1/messages/stat' }, options);
  }

  /** Today's usage against the daily message limit. */
  usage(options?: RequestOptions): Promise<MessageUsage> {
    return this.transport.request({ method: 'GET', path: '/v1/messages/usage' }, options);
  }
}

export function formatSendAt(value: Date | string | number | undefined | null) {
  if (value === undefined || value === null) return undefined;
  if (value instanceof Date) return value.toISOString().replace('.000Z', 'Z');
  return value;
}

function formValue(value: unknown): string {
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}
