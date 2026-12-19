## 1. Reproduce

- [x] 1.1 Add a test to `e2e/settings-visual.spec.ts` comparing the ground, border and corners of a Settings number field and text field with a choice's at 1280px and 390px on a light system, and checking that New automation's field keeps its dark box; capture screenshots of each. Verify: `npm run test:e2e -- npx playwright test e2e/settings-visual.spec.ts -g "same white box"` on unchanged styles fails because the fields are grey.
- [x] 1.2 Add a field to the kitchen sink's dark surface and a test to `e2e/design-system.spec.ts` for the shared parts, multi-line fields included: light at 960px, 390px with touch and in a narrow pane beside a list; held dark on a light system; dark at 390px and 960px. Verify: on unchanged styles every light check fails for the same reason and every dark check passes.

## 2. Fix

- [x] 2.1 Add `--tds-card-field` to the three palette blocks of `packages/design-system/src/styles.css`, use it in `.tds-card .tds-input`, and remove the repeated ground from 600px. Verify: both tests pass, and so does the rest of `e2e/design-system.spec.ts`, which holds every light token to its dark value on a dark surface.
- [x] 2.2 Check that no product stylesheet sets the ground of a `.tds-input` in a card. Verify: search `src/**/*.css` for `.tds-input` and for classes given to card fields.

## 3. Verify

- [x] 3.1 Add the requirement to `openspec/specs/design-system/spec.md`, with both tests tagged `// @covers design-system: A field in a card is the same box as a choice`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass. The change is archived in its own pull request after the merge.
- [x] 3.2 Run `npm run lint`, the workspace typecheck, `npm run check:ui` and `npx turbo run test:ci --filter=@terminay/design-system`. Verify: all pass.
- [x] 3.3 Review before and after screenshots of Settings Appearance and Remote access at 1280px and 390px, and New automation. Verify: Settings fields are white boxes and New automation is unchanged.
