## 1. Reproduce

- [x] 1.1 Add a `node --test` case in `packages/server-core/test/bot-banner.test.mjs` that sets and updates a banner whose content, summary, data value and key, action label and message, and idempotency key carry an injected token; verified by building (`npx turbo run build --filter=@terminay/server-core...`) and running it with `node --test --test-force-exit --test-timeout=120000` on unchanged code, and seeing it fail because the stored banner holds the raw token.

## 2. Redact banner writes

- [x] 2.1 In `runtime.ts`, open one redactor per `banner_set`/`banner_data`/`banner_clear` write inside its serialized section, check `this.current(id)` before and after opening it, and release it in `finally`; verified by a test that counts one acquire and one release per write, including a refused write.
- [x] 2.2 Add an iterative helper that redacts data string values and object keys; redact the idempotency key, summary, data, action ids, labels and messages before `replaySet`/`set`/`data`/`clear`, check the page's raw size before decoding, and redact the page after decoding; verified by the reproduction test's assertions on each field, `banner_get` and `banner.json`, and by tests for an action id that is the token and for deeply nested data.
- [x] 2.3 Type-check the idempotency key before redaction and length-check it after; verified by the reproduction test's `banner_clear` with a token-bearing key leaving no token in `banner.json`.
- [x] 2.4 Keep retries working with redacted arguments; verified by the reproduction test's retried `banner_set` returning the first result after the page file is gone, and a reused key with different arguments being refused as a conflict.
- [x] 2.5 Cover execution-bound secrets; verified by a test where `openRedactor` strips a runtime secret for a bot with no sign-in.

## 3. Refuse when redaction is impossible

- [x] 3.1 Replace `openRedactor`'s read wording with `Unable to safely store the banner with the current sign-in` for banner writes; verified by a test where `openRedactor` refuses and `banner_set`, `banner_data` and `banner_clear` are each refused with `unavailable` and the banner is unchanged.
- [x] 3.2 Verified by a test that stops the execution while `openRedactor` is pending, then sees `banner_data` refused and the banner unchanged.

## 4. Verify

- [x] 4.1 Run `npm test` in `packages/server-core` after building its dependencies, plus `npm run lint` and `npx turbo run typecheck --filter=@terminay/server-core...` at the root; verified by all passing.
- [x] 4.2 Run `openspec validate redact-bot-banner --strict` (no errors or warnings) and `openspec validate --all` (no new failures beyond the 18 already failing on `main`).
