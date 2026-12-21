## 1. Reproduce

- [x] 1.1 Add a `bots` E2E case that right-clicks an underlined word in the composer and expects its correction in a native menu, with `e2e/support/spelling.ts` serving a small dictionary — verified by `npm run test:e2e -- e2e/bots.spec.ts -g "misspelled word"` failing on unchanged code because no menu opens
- [x] 1.2 Capture the unchanged app on that right-click — verified by the image in the pull request

## 2. Desktop

- [x] 2.1 `electron/textFieldMenu.ts`: build the template from the `context-menu` parameters (suggestions or "No suggestions", Add to dictionary, edit actions by `editFlags`, nothing for text that is not editable) — verified by `scripts/text-field-menu.test.mjs`
- [x] 2.2 `electron/main.ts`: open that menu for every window that passes `securePrimaryWindow`, acting on the right-clicked `webContents` while it lives — verified by the E2E cases in 1.1 and 3.2
- [x] 2.3 A native menu clears the clipboard gate's pending right-click, and closes when its page is replaced — verified by `electron/clipboardReadGesture.test.ts` and `e2e/text-field-menu.spec.ts`

## 3. Verification

- [x] 3.1 `scripts/text-field-menu.test.mjs` covers items, order, disabled states, `&` in suggestions, password fields and each item's action, and runs in `smoke` — verified by that script and `scripts/script-test-reachability.test.mjs`
- [x] 3.2 E2E: Add to dictionary clears the mark and a correct word shows only edit actions (`e2e/bots.spec.ts`); a Settings field, a keyboard-opened menu, a password field, plain text and a terminal (`e2e/text-field-menu.spec.ts`) — verified by `npm run test:e2e` on both files
- [x] 3.3 Capture the fixed menu in the dark and light appearances — verified by the images rendering inline in the pull request
- [x] 3.4 Sync the delta into `openspec/specs/` so the `@covers` tags resolve — verified by `node scripts/spec-coverage.mjs`
- [x] 3.5 `npm run lint`, `npx tsc --noEmit`, the `smoke` menu tests, the E2E shard-list tests and `openspec validate --all` pass — verified by their output
- [x] 3.6 Every Gitea commit status on the pull request head SHA is `success` or `skipped` — verified by reading them back with `tea`
