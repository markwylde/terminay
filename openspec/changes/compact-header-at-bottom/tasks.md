## 1. Setting

- [x] 1.1 Add the device-local `compactHeaderPosition` setting (`'top' | 'bottom'`, default `'top'`, anything else normalises to `'top'`) to `src/types/settings.ts` and `src/terminalSettings.ts`, with a **Header position** select in a new Appearance › Phone layout section, and list it as `connection-host` in `packages/server-core/src/settings/classification.ts`. Verified by `src/terminalSettings.compactHeaderPosition.test.ts` (default, normalisation, device-local, field), tagged `// @covers workspace-and-project-tabs: Compact chrome row position`, added to the `smoke` list in `package.json`.

## 2. Workspace

- [x] 2.1 Move the visual-viewport keyboard detection from `TerminalPanel` into a module-level store read by `useSoftwareKeyboardVisible`, with one shared set of listeners and its threshold logic in a pure function, counting a shorter viewport only while something editable (including a frame) has focus, and use it in the panel. Verified by `src/components/softwareKeyboard.test.ts` and the existing `e2e/terminal.spec.ts` accessory tests.
- [x] 2.2 In `App.tsx` and `App.css`, mark the shell `app-shell--compact-header-bottom` when the compact layout is in effect, the setting is bottom and the shell has no macOS or Windows native-control inset; move the row to the bottom edge with CSS `order` and the bottom safe-area inset; and, while the software keyboard is up on a coarse pointer, collapse the row and compact status bar without changing the row's width. Verified by `e2e/compact-header-position.spec.ts`.
- [x] 2.3 Give Pixel a bottom inset of the bottom row's measured height in `src/pixel/Pixel.tsx`, dropping it and the status bar's while they are stowed. Verified by typecheck and the existing `e2e/pixel.spec.ts`.

## 3. Verification

- [x] 3.1 Add `e2e/compact-header-position.spec.ts` at 390px wide covering top (default) and bottom, each with the keyboard closed and open (accessory meets the keyboard, nothing overlaps), bottom with the compact status bar shown, a keyboard raised by another field, and a wide window ignoring the setting, capturing screenshots of each phone state. Tagged `// @covers workspace-and-project-tabs: Compact chrome row position`, `// @covers workspace-and-project-tabs: Header position applies only to phone layouts` and `// @covers workspace-and-project-tabs: Bottom compact chrome row gives way to the software keyboard`; run through `npm run test:e2e`.
- [x] 3.2 Sync the delta into `openspec/specs/workspace-and-project-tabs/spec.md` so the `@covers` tags resolve. Verified by `node scripts/spec-coverage.mjs`.
- [x] 3.3 `npm run lint`, `npm run check:ui`, `npx tsc --noEmit` (no errors in changed files), the bounded unit tests above, `node --test --test-force-exit --test-timeout=120000 scripts/e2e-shard-test-list.test.mjs`, `node scripts/spec-coverage.mjs` and `openspec validate --all` pass. Verified by command output.
