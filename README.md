<div align="center">

# Pocket Alert Node.js SDK

**Push notifications to your phone from Node.js and TypeScript.**

Send push notifications from your code, ask for an approval and wait for the answer, and manage your Pocket Alert account.

[![npm](https://img.shields.io/npm/v/pocketalert?color=f97316)](https://www.npmjs.com/package/pocketalert)
[![CI](https://github.com/PocketAlert/pocketalert-node/actions/workflows/ci.yml/badge.svg)](https://github.com/PocketAlert/pocketalert-node/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

[Website](https://pocketalert.app) · [Documentation](https://info.pocketalert.app/) · [npm](https://www.npmjs.com/package/pocketalert) · [Releases](https://github.com/PocketAlert/pocketalert-node/releases)

<img src="https://raw.githubusercontent.com/PocketAlert/pocketalert-node/main/assets/hero.png" alt="Code that asks for a deploy approval, and the push notification with Approve and Deny buttons" width="900">

</div>

## Features

- **Send in one call.** Pick the application, the device and the level, or reach every device by default.
- **Ask and wait.** `client.ask()` blocks until someone taps Approve or Deny on the phone and returns the answer.
- **Alert levels.** Levels run from `silent` to `critical`, and critical alerts get through Do Not Disturb.
- **Action buttons.** Open a URL, call a webhook or copy text right from the notification.
- **Scheduled delivery.** Send at a set time or after a delay, and cancel any time.
- **Images.** Attach a picture by URL or upload a file.
- **Manage everything.** Messages, applications, devices, webhooks with request history, and API keys. `iterate()` pages through the whole history for you.
- **Safe retries.** Failed requests are retried with backoff, but never in a way that could deliver a push twice.
- **Typed, no dependencies.** Node.js 20+, ESM, CommonJS and TypeScript types, built on the platform `fetch`.

## Quick start

```bash
npm install pocketalert
export POCKETALERT_API_KEY="..."   # from https://pocketalert.app/account/apikeys
```

```ts
import PocketAlert from 'pocketalert';

const client = new PocketAlert(); // reads POCKETALERT_API_KEY
await client.messages.send({ title: 'Hello', message: 'It works 🎉' });
```

CommonJS works too: `const { PocketAlert } = require('pocketalert');`

To receive it, install the Pocket Alert app ([iOS](https://apps.apple.com/us/app/pocket-alert/id6446805143), [Android](https://play.google.com/store/apps/details?id=com.pocketalert.app)) and sign in.

## Configuration

```ts
const client = new PocketAlert({
  apiKey: 'pa_...', // default: process.env.POCKETALERT_API_KEY, sent as the `Token` header
  bearerToken: undefined, // JWT alternative to apiKey, sent as `Authorization: Bearer <jwt>`
  baseURL: 'https://api.pocketalert.app', // default: process.env.POCKETALERT_BASE_URL, then this
  timeout: 30_000, // per attempt, in milliseconds
  maxRetries: 2, // extra attempts after a retryable failure
  fetch: undefined, // custom fetch implementation, e.g. undici's with a proxy agent
  defaultHeaders: {}, // sent with every request
});
```

The constructor throws `PocketAlertError` when neither an API key nor a bearer token is available.

Every method takes an optional last argument with per-request options:

```ts
await client.devices.list({ timeout: 5_000, maxRetries: 0, signal: AbortSignal.timeout(10_000) });
await client.messages.send(params, {
  idempotencyKey: 'deploy-1.4.2',
  headers: { 'X-Trace': 'abc' },
});
```

Request params and response fields use the API's snake_case names (`application_id`, `created_at`).

## Send notifications

```ts
const result = await client.messages.send({
  title: 'Disk almost full',
  message: 'db-1: 92% used',
  application_id: 'APP_TID', // optional
  device_id: 'DEVICE_TID', // optional; omit to reach every device
  level: 'high',
});
```

> The critical level and images need a paid plan. On the free plan critical is delivered as high, and a message with an image is refused with an error.

### Levels

| `level`      | Integer | Behavior                                                      |
| ------------ | ------- | ------------------------------------------------------------- |
| `'silent'`   | `-2`    | Delivered to the tray only, no sound or vibration             |
| `'low'`      | `-1`    | Quiet, does not interrupt                                     |
| `'default'`  | `0`     | Standard banner and sound                                     |
| `'high'`     | `1`     | Time-sensitive, gets through Focus and the scheduled summary  |
| `'critical'` | `2`     | Wakes the device through the silent switch and Do Not Disturb |

`level` accepts a name or its integer. Without `level`, the application's `default_level` applies, then `default`.
Responses report the level the server resolved as the integer `priority`.

### Action buttons

Up to three buttons per notification:

```ts
await client.messages.send({
  title: 'Build failed',
  message: 'main #512',
  actions: [
    { type: 'view', label: 'Open build', value: 'https://ci.example.com/512' },
    {
      type: 'http',
      label: 'Retry',
      value: JSON.stringify({ url: 'https://ci.example.com/512/retry', method: 'POST' }),
    },
    { type: 'copy', label: 'Copy commit', value: '9f2c1ab' },
  ],
});
```

`view` opens a URL, `http` fires a background request described by a JSON string, `copy` copies text.

### Scheduling

Deliver later with `send_at` or `delay` (up to 30 days ahead, not both):

```ts
import { isScheduled } from 'pocketalert';

const result = await client.messages.send({
  title: 'Standup',
  message: 'Starts in 5 minutes',
  send_at: new Date('2027-03-01T08:55:00Z'), // sent as RFC 3339
});
// send_at also accepts Unix seconds (1803891300), RFC 3339 strings, or 'YYYY-MM-DD HH:MM'
// in the account timezone. delay accepts '30m', '2h', '1h30m' or a number of seconds.

if (isScheduled(result)) {
  console.log(result.status, result.deliver_at_utc); // 'pending', RFC 3339
}

const pending = await client.scheduledMessages.list(); // status: 'pending' by default
const everything = await client.scheduledMessages.list({ status: 'all' });
await client.scheduledMessages.cancel(result.tid); // ConflictError once sent or canceled
```

`send` returns a `SentMessage` for immediate delivery or a `ScheduledMessageCreated` (with
`scheduled: true`) for delayed delivery; `isScheduled()` or `if (result.scheduled)` tells them apart.

### Images

Attach an image (paid plans, max 10 MB). A string is passed to the API as is, so it can be an http(s) URL
for the server to download, a data URL, or base64:

```ts
await client.messages.send({
  title: 'Chart',
  message: 'Daily traffic',
  image: 'https://example.com/chart.png',
});
```

Binary data (`Blob`/`File`, `Uint8Array`/`Buffer`, `ArrayBuffer`) is uploaded as `multipart/form-data`:

```ts
import { readFile } from 'node:fs/promises';

await client.messages.send({
  title: 'Camera',
  message: 'Motion detected',
  image: await readFile('snapshot.jpg'),
  imageFilename: 'snapshot.jpg', // optional; detected from PNG/JPEG/GIF/WebP bytes otherwise
});
```

## Ask and wait for an answer

`client.ask()` sends a question to the phone and waits for the answer. It long-polls in 25 s slices
until someone presses a button, the question expires (`timeout`, default 3600 s) or it is cancelled.

```ts
import { QuestionCancelledError, QuestionTimeoutError } from 'pocketalert';

try {
  const question = await client.ask({
    question: 'Deploy v1.4.2 to production?',
    details: '12 commits, migrations included',
    timeout: 900, // seconds
    default_answer: 'deny', // reported if nobody answers in time
  });
  if (question.answer?.option === 'approve') {
    await deploy();
  }
} catch (error) {
  if (error instanceof QuestionTimeoutError || error instanceof QuestionCancelledError) {
    console.log(`No answer: ${error.question.status}`);
  } else {
    throw error;
  }
}
```

Without `options` and `allow_text` the buttons are Approve (`approve`) and Deny (`deny`). Pass up to 3
`options` as labels or `{ id, label, auth, destructive }` objects, and `allow_text: true` for a text reply
(`answer.text`). An expired question whose `default_answer` was applied is returned with
`answer.default === true`. Network errors, 5xx and 429 while waiting keep polling; aborting the `signal`
cancels the question so the push disappears, then throws `APIUserAbortError`.

The lower-level calls are on `client.questions`:

```ts
const q = await client.questions.create({ question: 'Restart web-1?', options: ['Yes', 'No'] });
const latest = await client.questions.get(q.tid, { wait: 25 }); // long-poll up to 25 s
const recent = await client.questions.list({ status: 'pending' }); // newest 50
await client.questions.cancel(q.tid);
```

`questions.create` is never retried on network errors or 5xx, since a retry would send a second push.
Question timestamps (`created_at`, `expires_at`, `answered_at`) are RFC 3339.

## Manage your account

### Messages

```ts
const page = await client.messages.list({
  offset: 0,
  size: 50,
  sort: 'desc',
  device_id: 'dev-tid',
});
console.log(page.data, page.meta.total, page.meta.has_more);

for await (const message of client.messages.iterate({ size: 200 })) {
  console.log(message.tid, message.title); // follows meta.next_offset across pages
}

const message = await client.messages.get('msg-tid'); // the server marks it as read
await client.messages.markRead('msg-tid');
await client.messages.markAllRead();
await client.messages.delete('msg-tid');

const stats = await client.messages.stats(); // [{ date: '2026-09-20', count: 42 }, ...]
const usage = await client.messages.usage(); // { used, limit, unlimited, rejected, resets_at }
```

A message created by a question carries its outcome in `question` (status and answer).

The SDK deliberately does not wrap `DELETE /v1/messages/bulk`, which deletes every message on the account.

### Applications

```ts
const apps = await client.applications.list();
const app = await client.applications.create({
  name: 'Production API',
  color: '#FF5733',
  default_level: 1,
});
await client.applications.update(app.tid, { name: 'Prod API' }); // only the fields you pass change
const same = await client.applications.get(app.tid);
await client.applications.delete(app.tid);
```

### Devices

```ts
const devices = await client.devices.list();
const device = await client.devices.get(devices[0].tid);
await client.devices.update(device.tid, { name: 'Work iPhone' });
await client.devices.delete(device.tid);
```

A phone that receives push notifications can only be removed in the Pocket Alert app or console; with an API key the API refuses with 403 (`PermissionDeniedError`). Devices without push can be deleted with a key.

### Webhooks

An inbound webhook turns JSON sent to `https://p4a.me/wh/{url}` into a notification.

```ts
const webhook = await client.webhooks.create({
  name: 'Grafana',
  message: '%title%: %message%', // `*` forwards the whole payload
  application_id: app.tid,
  default_level: 1,
  actions: [{ type: 'view', label: 'Open', value: '%ruleUrl%' }], // or a pre-encoded JSON string
});

// omitted fields keep their current values
await client.webhooks.update(webhook.tid, {
  name: 'Grafana',
  message: '%title%: %message%',
  application_id: app.tid,
  is_active: true,
});

const history = await client.webhooks.history(webhook.tid, { page: 1, per: 50, status: 'error' });
await client.webhooks.delete(webhook.tid);
```

### API keys

```ts
const keys = await client.apiKeys.list();
const created = await client.apiKeys.create({ name: 'ci-agent' });
console.log(created.token); // plaintext key
await client.apiKeys.delete(created.tid);
```

## Error handling

Every failure is a `PocketAlertError`. HTTP errors are `APIError` subclasses with `status`, `message`
(the API's `error` field), `body` and `headers`:

| Condition                           | Class                       |
| ----------------------------------- | --------------------------- |
| 400                                 | `BadRequestError`           |
| 401                                 | `AuthenticationError`       |
| 403 (plan feature or limit)         | `PermissionDeniedError`     |
| 404, or 500 with `record not found` | `NotFoundError`             |
| 409                                 | `ConflictError`             |
| 422                                 | `UnprocessableEntityError`  |
| 429                                 | `RateLimitError`            |
| other 5xx                           | `InternalServerError`       |
| other non-2xx                       | `APIError`                  |
| network failure                     | `APIConnectionError`        |
| timeout                             | `APIConnectionTimeoutError` |
| your `AbortSignal` fired            | `APIUserAbortError`         |
| `ask()` expired unanswered          | `QuestionTimeoutError`      |
| `ask()` question cancelled          | `QuestionCancelledError`    |

```ts
import { NotFoundError, RateLimitError, APIError } from 'pocketalert';

try {
  await client.messages.send({ title: 'T', message: 'M' });
} catch (error) {
  if (error instanceof RateLimitError) {
    console.log(`Daily limit ${error.used}/${error.limit}, resets at ${error.resets_at}`);
    console.log(`Retry after ${error.retry_after} s`);
  } else if (error instanceof NotFoundError) {
    // missing application or device
  } else if (error instanceof APIError) {
    console.log(error.status, error.message, error.body);
  } else {
    throw error;
  }
}
```

## Retries and idempotency

Failed requests are retried up to `maxRetries` times (default 2):

- Network errors, timeouts, 408, 500, 502, 503 and 504 are retried for `GET`, `PUT` and `DELETE` only.
  `POST` is not retried on these, because a retried `POST /v1/messages` could deliver a duplicate push.
- A 500 `record not found` is a missing resource and is never retried.
- 429 is retried for every method, but only when `Retry-After` is at most 60 seconds. The daily message limit
  answers with a wait of hours, so it surfaces immediately as `RateLimitError`.
- The wait is `Retry-After` when present, otherwise 0.5 s doubling per attempt up to 8 s, with ±25% jitter.

`messages.send` sends an `Idempotency-Key` header: a fresh UUID per call, reused across that call's retries,
or your own via `{ idempotencyKey }`. The server will start honouring it in a future release; sending it now
keeps today's SDK versions safe once it does.

## Timestamps

`created_at`, `deliver_at` and `last_submission_at` are display strings in the account timezone,
formatted `DD.MM.YYYY HH:MM:SS` (for example `04.01.2025 09:12:08`). They are not ISO 8601 and the SDK
returns them unparsed. Fields ending in `_utc`, and `resets_at`, are RFC 3339 and safe to pass to `new Date()`.

## Other SDKs and tools

[Python](https://github.com/PocketAlert/pocketalert-python) · [Go](https://github.com/PocketAlert/pocketalert-go) · [PHP](https://github.com/PocketAlert/pocketalert-php) · [CLI](https://github.com/PocketAlert/cli)

<details>
<summary><b>Development</b></summary>

```bash
npm install
npm run lint && npm run typecheck && npm test
npm run build
bash scripts/contract-test.sh # contract tests against a Prism mock of the spec (PORT, default 4011)
```

`spec/openapi.json` is a copy of the [published OpenAPI spec](https://pocketalert.app/openapi.json). The `spec-sync` workflow refreshes it daily and opens a pull request with the contract test result.

**Release.** Update `version` in `package.json`, `VERSION` in `src/version.ts` and [CHANGELOG.md](CHANGELOG.md), merge to `main`, then push a matching tag:

```bash
git tag v0.1.0 && git push origin v0.1.0
```

The release workflow checks that the tag matches the version, runs the tests, publishes to npm and creates the GitHub release.

</details>

## License

[MIT](LICENSE)
