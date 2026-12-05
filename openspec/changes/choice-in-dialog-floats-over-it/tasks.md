## 1. Reproduce

- [x] 1.1 Add `e2e/dropdown-in-dialog.spec.ts` (delete-worktree dialog, desktop and phone width) and the kitchen-sink tests in `e2e/design-system.spec.ts` (light and dark, 960px and 390px) asserting the dialog's box is unchanged when its choice opens. Verified: `npm run test:e2e -- e2e/dropdown-in-dialog.spec.ts e2e/design-system.spec.ts --grep "804|delete-worktree dialog"` fails 5/5 on unchanged code with the dialog's height and top changing.

## 2. Design system

- [x] 2.1 `OptionPopup` always renders `Popup`; delete `InPlaceList`. Verified: no `InPlaceList` or `inDialog` left in `packages/design-system/src` (`grep`), typecheck passes.
- [x] 2.2 `Popup` treats an anchor inside `.tds-dialog` as nested, so opening it does not close the dialog. Verified: E2E — after Escape or a pick the dialog is still open and focus is on the box.
- [x] 2.3 Remove the `InDialog` context and its provider in `Confirm`; the `.tds-in-place` CSS and its comment; the in-place-only `.tds-dialog[data-wide] .tds-choice-box[data-open]` rules and `.tds-dialog .tds-choice-field` flex/`order` rules; update the stale comments in `root.tsx`. Verified: `grep -rn "InDialog\|tds-in-place\|InPlaceList" packages src` finds nothing; lint passes.
- [x] 2.4 Rule 18 (`rules/1-layout.md`) and rule 31 (`rules/3-controls-and-overlays.md`) and their sections in `kitchen-sink/public/guide.html` say a choice in a dialog opens over it, joined to its box, and never resizes or moves it. Verified: a new rules test asserts that wording in rule 18 and in the guide; design-system package tests pass.
- [x] 2.6 Centre the wide dialog with `margin: auto` instead of a half-pixel transform, so a box joined to a menu over it is drawn on whole pixels. Verified: `expectBleedsIntoButton` passes for the choice in the app's dialog.
- [x] 2.7 A popup stacked on a dialog is `role="dialog"` `aria-modal` named after its choice, and Popup's document Escape skips only its own frame. Verified: E2E aria snapshot of the stacked popup; Escape closes only the options.
- [x] 2.5 Add ADR-0175 to `openspec/adr/README.md`. Verified: the index lists it.

## 3. Tests

- [x] 3.1 Update `e2e/design-system.spec.ts` (including the "opens in place" test and its title) and `e2e/folder-delete-dialog-visual.spec.ts`, which asserted the options open inside the dialog, to the new contract. Verified: they pass under `npm run test:e2e`.
- [x] 3.3 Extend the reproduction tests: the options bleed into the box (`expectBleedsIntoButton`) from 600px; Tab closes only the options; a press where Delete is closes only the options and deletes nothing; the listbox and its options are in the accessibility tree (`ariaSnapshot`) while the dialog is `aria-modal`. Verified: they pass under `npm run test:e2e`.
- [x] 3.2 Re-run the reproduction tests from 1.1 on the fix. Verified: all pass; screenshots captured light/dark, desktop/phone.

## 4. Checks

- [x] 4.1 Lint, typecheck and the design-system and affected unit tests pass. Verified: `npm run lint`, `npm run typecheck`, bounded `node --test` for the design-system package.
- [x] 4.2 `openspec validate --all` passes.
