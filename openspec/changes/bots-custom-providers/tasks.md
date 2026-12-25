## 1. Protocol and client

- [x] 1.1 `BotSignIn` `custom`, `customProviderUrl`, URL normaliser, operations and client methods. Verified by typecheck and `packages/client-core` tests.

## 2. Server (`packages/server-core/test/bot-custom-provider.test.mjs`, `node --test --test-force-exit --test-timeout=120000`)

- [x] 2.1 Store and service rules: save and model reset, driver change, bot deletion, no-model refusal kept in `startUserMessage`, remember model. Verified by the test.
- [x] 2.2 Credential operations: address-bound key, save, copy, delete, model list limits. Verified by the test against a local provider.
- [x] 2.3 Launch environment and arguments for both drivers, pinned settings, redaction. Verified by the test.

## 3. UI

- [x] 3.1 `Choice` `search` prop; Custom Provider controls, model lookup and typed id; Agent card omits Model; "No model chosen"; Chat offers Open Sign-in. Verified by `scripts/bots-ui.test.mjs`.

## 4. Verification

- [ ] 4.1 Tag a test `// @covers` for every added requirement. Verified by `node scripts/spec-coverage.mjs`.
- [ ] 4.2 `openspec validate --all`, lint, typecheck, width-cap check. Verified by each exiting 0.
- [ ] 4.3 Screenshots, light and dark, desktop and phone width. Verified by viewing each.
