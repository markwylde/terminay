## 1. Reproduce

- [x] 1.1 Add `e2e/appearance.spec.ts` asserting Light / System-light turn the main window, tab bar, terminal, Home and Settings light; run it on unchanged code through `npm run test:e2e` and record the failure. Verified by the recorded failing output.

## 2. Tokens

- [x] 2.1 Rewrite the tokens in `packages/design-system/src/styles.css` as a dark set and a light set selected by `data-tds-theme` (with `.tds-dark`, `[data-joined-dark]` and the no-theme media fallback); update `packages/design-system/test/rules.test.mjs` and add a test that both light copies are equal. Verified by the design-system tests.
- [x] 2.2 Add semantic tokens for product colours with no token, each with both values, and contrast-test the new text/ground pairs. Verified by the design-system tests.
- [x] 2.3 Alias ADR-0126's `--status-*` to the design-system status tokens. Verified by `check:ui` and screenshots.
- [x] 2.4 Update rule 2 (`packages/design-system/rules/1-layout.md`), the visual guide and both `terminay-ui` skill copies; add a theme switch to the kitchen sink. Verified by `packages/design-system/test/rules.test.mjs`.

## 3. Setting and plumbing

- [x] 3.1 Add `appearance` (default `dark`) and `lightTheme` device settings with normalisation, classify both `connection-host` in `packages/server-core/src/settings/classification.ts`, and unit-test them (`// @covers appearance: Appearance setting`). Verified by bounded `node --test`.
- [x] 3.2 Add the Appearance choice (section `appearance-mode`) and the Light palette fields in Settings › Theme; fix the colour-fallback lookup for `lightTheme.*`. Verified by E2E.
- [x] 3.3 Add `src/shared/appearance.ts` (resolve, store, sync, System listener, pop-out documents) with unit tests (`// @covers appearance: System follows the operating system live`); call it from `useTerminalSettings`; deliver device settings changes without waiting on the server. Verified by unit tests and E2E.
- [x] 3.4 Electron: `nativeTheme.themeSource` from the device setting at start, on save and on file-watch; background colour and Windows title-bar overlay follow; About document light colours; Browser About gets the resolved appearance. Unit-test the About document (`// @covers appearance: Native window chrome follows the appearance`). Verified by bounded `node --test`.
- [x] 3.5 Terminals: `themeForAppearance` used by every `resolveTerminalTheme` caller (TerminalPanel, presentation options, App, Recordings, Settings preview); live re-apply on change; unit-test defaults' contrast and selection (`// @covers appearance: Terminals have a light palette`). Verified by bounded `node --test` and E2E.

## 4. Product screens on tokens

- [x] 4.1 Replace raw colours in `src/index.css`, `src/App.css`, `src/settings.css` with tokens and remove `tds-dark` / `<Dark>` holds from product screens (Home, sidebar, folders, menus, terminal overlays, in-page windows, compact pages, What's New, app windows). Verified by E2E grounds.
- [x] 4.2 Same for the file viewer, folder viewer, git panel, sidebar, dictation overlay, app windows, server desktop, shared shell, recordings and web/phone CSS. Verified by screenshots.
- [x] 4.3 Monaco and the Documentation editor follow the appearance live; What's New gets `?theme=`; bot banners and app windows get the current token values and `color-scheme`. Verified by E2E (`// @covers appearance: Every screen follows the appearance`).
- [x] 4.4 Update `e2e/design-system.spec.ts` and `e2e/settings-visual.spec.ts` for appearance-selected tokens; lower `scripts/ui-adherence/counts.json` with `npm run check:ui -- --update`. Verified by `npm run check:ui` and E2E.

## 5. Verify

- [ ] 5.1 `npm run lint`, typecheck, `npm run check:ui`, bounded `node --test` suites (incl. design-system and server-core), `node scripts/spec-coverage.mjs`, `openspec validate --all`, width-cap check. Verified by their output.
- [ ] 5.2 `npm run test:e2e` for `e2e/appearance.spec.ts`, `e2e/design-system.spec.ts` and `e2e/settings-visual.spec.ts` passes; capture Home, a project with terminals, a menu and Settings in Light and Dark at 1280 and 390. Verified by the attached screenshots.
