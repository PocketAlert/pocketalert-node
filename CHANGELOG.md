# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [0.1.0] - 2026-12-26

### Added

- `PocketAlert` client with API key (`Token`) or bearer token auth, `POCKETALERT_API_KEY` /
  `POCKETALERT_BASE_URL` environment fallback, per-attempt timeout, retries and custom `fetch`.
- Resources: `messages` (send, list, iterate, get, delete, markRead, markAllRead, stats, usage),
  `scheduledMessages` (list, cancel), `applications`, `devices`, `webhooks` (including history)
  and `apiKeys`.
- Image attachments as URL/data URL/base64 strings or binary multipart uploads.
- Scheduling via `send_at` (`Date`, RFC 3339, Unix seconds) and `delay`; `isScheduled()` type guard.
- Automatic `Idempotency-Key` on `messages.send`, reused across retries.
- Typed error hierarchy, including `RateLimitError` with daily-limit fields.
- ESM, CommonJS and TypeScript declarations; zero runtime dependencies.
- Approvals: `client.questions` (`create`, `get` with long-poll `wait`, `list`, `cancel`) and
  `client.ask()`, which asks a question on the phone and waits for the answer, long-polling in 25 s slices.
  It returns the answered question (or an expired one with its `default_answer` applied), throws
  `QuestionTimeoutError` / `QuestionCancelledError`, and cancels the question when the `signal` aborts.
- `Question`, `QuestionAnswer`, `QuestionOption`, `QuestionStatus` and related param types.

[0.1.0]: https://github.com/PocketAlert/pocketalert-node/releases/tag/v0.1.0
