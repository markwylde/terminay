## 1. Reproduce

- [x] 1.1 Add `e2e/settings-collections.spec.ts` asserting, for Servers, Macros, Workflows and Extensions at 1280px, at most one collection column visible, one empty state for the naturally empty Servers and Workflows, and the add action in the page header; tag it for the added requirements and `terminal-workflows: Workflows library in Settings`. Verified: it fails on unchanged code with two columns visible and two Workflows empty messages.

## 2. Settings shell

- [x] 2.1 In `SharedSettingsRouteBody`, drop the columns layout: run the stage at every width, draw an open item through `SidebarPage`'s `inside` (back link named by the category), set `data-settings-layout` to `narrow` or `page`, start an unheld stage on `list`, and draw a list-less category's page on the `list` stage. Verified: the new E2E sees one column and a back link; `settings.spec` narrow/wide test.
- [x] 2.2 Add `listActions` and `empty` to `SettingsCategoryParts` and the shell props; draw `listActions` (list) or `detailActions` (item) in the page header beside the status, and `empty` as the whole section on the list stage. Verified: E2E finds the add action in the page header and one empty state.
- [x] 2.3 Add `showList()` to the shell navigation. Verified: E2E deleting the open macro shows the list.
- [x] 2.4 Remove the list column's and the detail's header bands; the list fills the section in `src/settings.css`; rows that open a page end in the next chevron (`SettingsListSections`, macro library). Verified: E2E list width check; `in-page-windows` spec.
- [x] 2.5 `SettingsWindow`: a URL or command naming only a section opens the list; one naming an item, a search result, or Connect a server opens the item. Verified: `settings.spec` "Opening Settings at a macro" and search tests.

## 3. Categories

- [x] 3.1 Macros: New macro, and while unsaved the save state, Save and Discard, as `listActions`; load/save errors above the list; `empty` when loaded with no macros and no categories; deleting the open macro shows the list. Verified: `settings-collections` and `macros` E2E.
- [x] 3.2 Workflows: the same as Macros; the unavailable state is the whole section. Verified: `settings-collections` and `workflows` E2E.
- [x] 3.3 Servers: Add server… as `listActions`; notices above the list; `empty` when there are no saved servers; forgetting the open server or cancelling Add server shows the list. Verified: `settings-collections` and `settings-remote-access` E2E.
- [x] 3.4 Extensions: Install extension… becomes `listActions`, not a list row, and selects the install page; the error banner shows above the list. Verified: `settings.spec` extensions test and the forge/agent-feed specs.

## 4. Specs, tests and checks

- [ ] 4.1 Update existing E2E and fixture-backed specs that assumed side-by-side columns, header bands or the Install extension… row. Verified: they pass in `npm run test:e2e`.
- [x] 4.2 Sync the delta specs into `openspec/specs/` (settings-shortcuts-and-desktop-integration, terminal-workflows, extension-platform). Verified: `node scripts/spec-coverage.mjs` passes with the new `@covers` tags.
- [ ] 4.3 Lint, typecheck, `npm run check:ui` (update the baseline with `-- --update` only if a count falls), unit tests, `openspec validate --all`. Verified: all pass.
- [ ] 4.4 Capture screenshots (each collection empty and with items, an opened item with its back link, 1280 and 390, light and dark). Verified: attached to the PR.
