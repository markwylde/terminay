## 1. Reproduce

- [x] 1.1 Add `src/keyboardShortcuts.test.ts`: for every recordable modifier combination on macOS and Windows/Linux, the accelerator recorded from an event matches that event; ⌘⌃K (macOS) and Ctrl+Meta+K (Windows/Linux) resolve to their bound command; extra or missing modifiers (including Alt and Shift) do not match; the secondary modifier alone matches only itself; `+`-key shortcuts match; ⌘Q stays reserved as `CmdOrCtrl+Q`, `Meta+Q` and `CmdOrCtrl+Meta+Q` while ⌘⌃Q is not reserved. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/keyboardShortcuts.test.ts` fails on unchanged code for the combinations that hold both Control and Meta/Command, the `+` key and `Meta+Q`.

## 2. Fix

- [x] 2.1 In `eventMatchesAccelerator`, split with `splitAccelerator`, normalize the event key with the recorder's aliases, and derive required Control and Meta/Command from the accelerator per platform, comparing each with the event independently. Verified by 1.1 passing.
- [x] 2.2 In `isReservedSystemAccelerator`, treat a macOS accelerator as reserved when it resolves to Command alone with `Q`. Verified by 1.1 passing.
- [x] 2.3 Add `src/keyboardShortcuts.test.ts` to `npm run test:workspace-models`. Verified: after `npx turbo run build --filter=terminay...`, `npm run test:workspace-models` passes and lists the new tests.

## 3. Verify

- [x] 3.1 `npm run lint` and `npx tsc --noEmit` pass.
- [x] 3.2 `openspec validate --all` reports no failure from this change (its 15 failing items are the same on main).
