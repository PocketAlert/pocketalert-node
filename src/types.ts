export type LevelName = 'silent' | 'low' | 'default' | 'high' | 'critical';

/**
 * Delivery level as a name or an integer: -2 silent, -1 low, 0 default, 1 high, 2 critical.
 * `critical` bypasses Do Not Disturb and is a paid feature; free plans get `high`.
 */
export type Level = LevelName | -2 | -1 | 0 | 1 | 2;

/** Level the server resolved: -2 silent, -1 low, 0 default, 1 high, 2 critical. */
export type Priority = -2 | -1 | 0 | 1 | 2;

/**
 * Timestamp rendered as `DD.MM.YYYY HH:MM:SS` in the account timezone. Not ISO 8601,
 * so it is kept as a string rather than parsed into a `Date`.
 */
export type DisplayTime = string;

/** RFC 3339 timestamp. */
export type DateTimeString = string;

export type ActionType = 'view' | 'http' | 'copy';

/** Notification action button. */
export interface Action {
  type: ActionType;
  label: string;
  /**
   * `view`: an http(s) URL. `http`: a JSON string `{"url", "method", "headers", "body"}`.
   * `copy`: literal text.
   */
  value: string;
}

export interface Attachment {
  tid: string;
  file_name: string;
  content_type: string;
  file_size: number;
  link?: string;
}

/** Text is sent as JSON (http(s) URL, data URL or base64); binary switches to a multipart upload. */
export type ImageInput = string | Blob | Uint8Array | ArrayBuffer;

export interface MessageSendParams {
  title: string;
  message: string;
  /** Application TID. */
  application_id?: string;
  /** Device TID, or `all`. Omit to reach every device. */
  device_id?: string;
  level?: Level;
  /** Up to 3 buttons. */
  actions?: Action[];
  /**
   * Deliver later. A `Date` is sent as RFC 3339; strings (RFC 3339, or
   * `YYYY-MM-DD HH:MM` in the account timezone) and Unix seconds pass through.
   * Mutually exclusive with `delay`.
   */
  send_at?: Date | string | number;
  /** Deliver after a relative delay: `"30m"`, `"2h"`, or a number of seconds. */
  delay?: string | number;
  /** Image attachment (paid plans), max 10 MB. */
  image?: ImageInput;
  /** Filename for a binary `image`; derived from the file name or content type when omitted. */
  imageFilename?: string;
}

/** Message accepted for immediate delivery. */
export interface SentMessage {
  tid: string;
  title: string;
  message: string;
  priority: Priority;
  application?: string;
  device?: string;
  actions?: Action[];
  attachment?: Attachment;
  created_at: DisplayTime;
  /** Absent on immediate sends; lets `if (result.scheduled)` narrow the union. */
  scheduled?: never;
}

/** Message stored for delayed delivery (returned when `send_at` or `delay` is in the future). */
export interface ScheduledMessageCreated {
  tid: string;
  scheduled: true;
  status: 'pending';
  title: string;
  message: string;
  priority: Priority;
  deliver_at: DisplayTime;
  deliver_at_utc: DateTimeString;
  tz: string;
  application?: string;
  device?: string;
  actions?: Action[];
  attachment?: Attachment;
}

export type MessageSendResult = SentMessage | ScheduledMessageCreated;

export interface Message {
  tid: string;
  title: string;
  message: string;
  /** Application name, empty when none. */
  application: string;
  /** Device name, `All devices`, or empty. */
  device: string;
  is_read: boolean;
  priority: Priority;
  was_scheduled: boolean;
  actions?: Action[];
  attachment?: Attachment;
  /** Only on messages created by `questions.create()` or `ask()`. */
  question?: MessageQuestion;
  created_at: DisplayTime;
}

/**
 * Outcome of the question a message carries. Read it from here, not from the message text:
 * whoever sends a message writes its text.
 */
export interface MessageQuestion {
  /** Question TID, for `questions.get()`. */
  tid: string;
  status: QuestionStatus;
  answer: QuestionAnswer | null;
  answered_at: DateTimeString | null;
  expires_at: DateTimeString;
}

export interface MessageListParams {
  offset?: number;
  /** Page size (server default 1000). */
  size?: number;
  sort?: 'asc' | 'desc';
  /** Only messages targeted at this device TID. */
  device_id?: string;
}

export interface MessagePageMeta {
  total: number;
  has_more: boolean;
  next_offset: number;
}

export interface MessagePage {
  data: Message[];
  meta: MessagePageMeta;
}

export interface MessageStat {
  /** `YYYY-MM-DD` in the account timezone. */
  date: string;
  count: number;
}

export interface MessageUsage {
  /** Messages accepted today (UTC day). */
  used: number;
  /** Daily limit; null when unlimited. */
  limit: number | null;
  unlimited: boolean;
  /** Requests rejected today by the limit. */
  rejected: number;
  resets_at: DateTimeString;
}

export type ScheduledStatus = 'pending' | 'sending' | 'sent' | 'canceled' | 'failed';

export interface ScheduledMessageListParams {
  /** Server default: `pending`. */
  status?: ScheduledStatus | 'all';
}

export interface ScheduledMessage {
  tid: string;
  title: string;
  message: string;
  priority: Priority;
  status: ScheduledStatus;
  deliver_at: DisplayTime;
  deliver_at_utc: DateTimeString;
  tz: string;
  application: string;
  device: string;
  actions?: Action[];
  created_at: DisplayTime;
}

export interface Application {
  tid: string;
  name: string;
  color: string;
  /** Level used when neither the message nor its webhook sets one, `null` when not set. */
  default_level: Priority | null;
  is_active: boolean;
  created_at: DisplayTime;
}

export interface ApplicationUpdateParams {
  name?: string;
  description?: string;
  /** Hex color, e.g. `#FF5733`. */
  color?: string;
  icon?: string;
  /** Level used when a message sets none: -2 silent … 2 critical. */
  default_level?: Priority;
  /** The server ignores zero values on update, so `false` does not deactivate yet. */
  is_active?: boolean;
}

export interface ApplicationCreateParams extends ApplicationUpdateParams {
  name: string;
}

export interface Device {
  tid: string;
  serial_number: string;
  name: string;
  is_active: boolean;
  created_at: DisplayTime;
}

export interface DeviceUpdateParams {
  name: string;
}

export interface Webhook {
  tid: string;
  name: string;
  /** Slug of the inbound URL `https://p4a.me/wh/{url}`. */
  url: string;
  application_tid: string;
  device_tid: string;
  /** Template; `*` forwards the whole payload. */
  message: string;
  /** JSON-encoded actions template, empty when none. */
  actions: string;
  /** Returned by `webhooks.get`. */
  default_level?: Priority | null;
  /** Absent in the create response. */
  is_active?: boolean;
  created_at: DisplayTime;
}

interface WebhookInputBase {
  name: string;
  /** Template rendered from the incoming JSON: `*` outputs the whole payload, `%field.path%` extracts values. */
  message: string;
  /** Custom slug; generated when omitted on create. */
  url?: string;
  /** Application TID. */
  application_id?: string;
  /** Device TID or `all`. */
  device_id?: string;
  /** Up to 3 actions whose `label`/`value` may contain `%field.path%`; a pre-encoded JSON string is sent as is. */
  actions?: Action[] | string;
}

export interface WebhookCreateParams extends WebhookInputBase {
  default_level?: Priority;
}

/** Omitted fields keep their current values. */
export interface WebhookUpdateParams extends WebhookInputBase {
  is_active?: boolean;
}

export interface WebhookHistoryParams {
  page?: number;
  /** 1–200, server default 50. */
  per?: number;
  status?: 'success' | 'error';
}

export interface WebhookRequest {
  id?: number;
  method?: string;
  source_ip?: string;
  content_type?: string;
  query?: string;
  headers?: Record<string, string> | null;
  body?: string;
  size?: number;
  status?: 'success' | 'error';
  error_code?: string;
  rendered_message?: string;
  message_tid?: string;
  priority?: Priority | null;
  duration_ms?: number;
  created_at?: DisplayTime;
}

export interface WebhookHistory {
  requests: WebhookRequest[];
  total: number;
  page: number;
  per: number;
  /** 0 means unlimited. */
  retention_days: number;
  webhook: {
    tid?: string;
    name?: string;
    url?: string;
    is_active?: boolean;
  };
}

export interface ApiKey {
  tid: string;
  name: string;
  /** Plaintext API key. */
  token: string;
  is_active: boolean;
  created_at: DisplayTime;
}

export interface ApiKeyCreateParams {
  name: string;
}

export interface ApiKeyCreated {
  tid: string;
  name: string;
  /** Plaintext API key. */
  token: string;
}

export type QuestionStatus = 'pending' | 'answered' | 'expired' | 'cancelled';

/** A button on the question push. */
export interface QuestionOption {
  /** Returned as `answer.option`. Defaults to the label. */
  id?: string;
  label: string;
  /** Require unlocking the phone to press it. */
  auth?: boolean;
  /** Show the button in red. */
  destructive?: boolean;
}

export interface QuestionCreateParams {
  question: string;
  title?: string;
  /** Extra text shown under the question. */
  details?: string;
  /**
   * Up to 3 buttons (including the text field), as labels or objects. Without options and
   * `allow_text` the buttons are Approve (`approve`) and Deny (`deny`).
   */
  options?: Array<string | QuestionOption>;
  /** Add a text reply field. */
  allow_text?: boolean;
  text_placeholder?: string;
  /** Option id reported as the answer if the question expires. */
  default_answer?: string;
  /** Seconds until the question expires, 30–86400. Server default 3600. */
  timeout?: number;
  /** Hold the request open up to this many seconds (0–900) for the answer. */
  wait?: number;
  /** Application TID. */
  application_id?: string;
  /** Device TID, or `all`. */
  device_id?: string;
  level?: Level;
  /**
   * POSTed the question once it closes, signed with
   * `X-PocketAlert-Signature: sha256=<HMAC of the body with callback_secret>`.
   */
  callback_url?: string;
}

/** `ask()` picks `wait` itself and polls until the question closes. */
export type AskParams = Omit<QuestionCreateParams, 'wait'>;

export interface QuestionGetParams {
  /** Hold the request open up to this many seconds (0–900) while the question is pending. */
  wait?: number;
}

export interface QuestionListParams {
  status?: QuestionStatus;
}

export interface QuestionChoice {
  id: string;
  label: string;
}

export interface QuestionAnswer {
  /** Id of the pressed option. */
  option: string | null;
  label: string | null;
  /** Text reply. */
  text: string | null;
  /** True when the question expired and this is `default_answer`. */
  default?: boolean;
}

export interface Question {
  tid: string;
  status: QuestionStatus;
  question: string;
  options: QuestionChoice[];
  allow_text: boolean;
  default_answer?: string;
  answer: QuestionAnswer | null;
  answered_at: DateTimeString | null;
  expires_at: DateTimeString;
  created_at: DateTimeString;
  message_tid: string;
  /** Only in the create response, when `callback_url` was given. */
  callback_secret?: string;
}
