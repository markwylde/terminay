## Why

A bot that prints its own API key into its banner page, summary, data or action labels shows that key to everyone who opens its tab, and the key stays on disk in `banner.json`. The same text posted to chat is redacted. Terminay promises that every token value it injected into a bot is replaced with `[redacted]` before anything is stored or sent to a client (terminay-bots, Session storage bounds and redaction); banner writes break that promise (#1018).

## What Changes

- `banner_set` redacts the page content, the summary, every string in the data (values and object keys), and each action's id, label and message before the banner is checked, stored or sent. Redaction covers the bot's sign-in tokens and the secrets bound to the calling execution, as chat posts do.
- `banner_data` redacts its summary and data the same way.
- `banner_set`, `banner_data` and `banner_clear` redact the idempotency key before it is checked or stored, as chat posts already do. Retries still match their key.
- When the bot's sign-in cannot be read to redact, a banner write is refused and the banner is unchanged, as a chat post is. A write whose execution stops while redaction is prepared changes nothing.

## Capabilities

### New Capabilities

<!-- none -->

### Modified Capabilities

- `bot-banner`: banner writes redact injected token values before anything is checked, stored or sent, keep their idempotency, and refuse when they cannot redact. The `bot-banner` capability is still defined by the unarchived change `openspec/changes/bot-banner/`; that change archives first, and this change's ADDED requirements then extend its spec.

## Impact

- `packages/server-core/src/botService/runtime.ts` (`banner_set`, `banner_data`, `banner_clear` handling).
- `packages/server-core/src/botService/banner.ts` (`redactBannerJson` and `redactBannerActions` helpers).
- `packages/server-core/test/bot-banner.test.mjs` (reproduction, retry, refusal and stop tests).
- No protocol, client or storage-format change. Banners stored before this change are not rewritten; the next `banner_set` replaces their content, and earlier idempotency keys age out of the 64 kept.
