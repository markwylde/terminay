## 1. Reproduce

- [x] 1.1 Add `src/keyboardShortcuts.test.ts`: for every combination of Command/Meta and Control (with Shift, and Alt off macOS) on macOS and Windows/Linux, the accelerator recorded from an event matches that event; ⌘⌃K (macOS) and Ctrl+Meta+K (Windows/Linux) resolve to their bound command; extra or missing modifiers (including Alt and Shift) do not match; the secondary modifier alone matches only itself; the other platform's spelling alone matches nothing and alongside `CmdOrCtrl` adds nothing; `+`-key shortcuts match and are labelled; named keys (`Esc`, `Space`, `Enter`) match; ⌘Q stays reserved as `CmdOrCtrl+Q`, `Meta+Q` and `CmdOrCtrl+Meta+Q` while ⌘⌃Q is not reserved. Verified: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/keyboardShortcuts.test.ts` fails on unchanged code (11 of 28) for exactly the combinations that hold both Control and Meta/Command, the `+` key, named-key aliases and `Meta+Q`; the foreign-spelling tests pass on unchanged code too.

## 2. Fix

- [x] 2.1 In `eventMatchesAccelerator`, split with `splitAccelerator`, normalize the event key with the recorder's aliases, and derive required Control and Meta/Command from the accelerator per platform, comparing each with the event independently; the other platform's spelling alone matches nothing. Split shortcut labels the same way. Verified by 1.1 passing.
- [x] 2.2 In `isReservedSystemAccelerator`, treat a macOS accelerator as reserved when it names `CmdOrCtrl` or `Meta` with `Q` and no Control, Alt or Shift. Verified by 1.1 passing.
- [x] 2.3 Add `src/keyboardShortcuts.test.ts` to `npm run test:workspace-models`. Verified: after `npx turbo run build --filter=terminay...`, `npm run test:workspace-models` passes and lists the new tests.

## 3. Verify

- [x] 3.1 `npm run lint` and `npx tsc --noEmit` pass.
- [x] 3.2 `openspec validate --all` reports no failure from this change (its 15 failing items are the same on main).
