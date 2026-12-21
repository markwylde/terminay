## 1. Reproduce

- [x] 1.1 Add `packages/remote-desktop/test/real/display-dialog.test.mjs`: a collapsed tab, an output that goes and comes back on a new desktop and on one with a saved `/Notify`, and Display opened on request. Verified: on unchanged code the first three fail and the last passes, on Debian bookworm and trixie.

## 2. Keep the output connected

- [x] 2.1 Add `minSide` to `DesktopResizeLimits` and have `RfbClientFilter.admitResize` send a request below it as one the display server refuses, outside the rate limit. Verify: `resize.test.mjs`, whose 0 by 0 case expected 1 by 1, covers 0 by 0, one short side, exactly 32, and a refusal while a real size waits; the collapsed-tab real-display test passes.
- [x] 2.2 Have the canvas follow its size only while its layer is at least 32 pixels each way. Verify: a unit test drives sizes through the observer and asserts when the viewer asks, and `e2e/server-desktop-keyboard.spec.ts` hides and shows a tab and asserts every size asked for. Verified: with the original viewer it fails, having asked for 0 by 0.
- [x] 2.3 Correct the minimum in `add-server-desktop`'s delta and design. Verify: `openspec validate add-server-desktop` passes.

## 3. Never open Display for a returning screen

- [x] 3.1 Generate a `displays` channel in the shared session script with `/Notify` 0, locked. Verify: rebuild `@terminay/remote-desktop`, then both returning-output tests pass and Display still opens on request.
- [x] 3.2 Check the generated setting in a test CI runs, since CI has no real display. Verify: `session-assets.test.mjs` runs the script's own configuration step and fails without the setting.

## 4. Verify

- [x] 4.1 Run the whole real-display suite on both Debian releases, the `remote-desktop` tests, `server-core`'s bot-rfb, bot-image and server-desktop tests, lint, typecheck, `node scripts/spec-coverage.mjs`, and `openspec validate --all`. Verify: all pass.

The `@covers` tags are added when the change is archived: the coverage check reads the main specs, which do not hold these requirements until then.
