## 1. Reproduce

- [x] 1.1 Add a unit test replaying the reports MDXEditor made opening `AGENTS.md` (initial parse, then a non-initial auto-link respelling) and asserting neither is an edit; verify it fails on unchanged code.
- [x] 1.2 Add `e2e/documentation-open-does-not-save.spec.ts`: open hand-wrapped, inline-code-URL, table, and frontmatter + code block documents from Explorer and the Documentation pane, switch Document → Text → Document, and assert the files on disk are unchanged; verify it fails on unchanged code via `npm run test:e2e`.

## 2. Report filter

- [x] 2.1 Add `edited()` to `createDocumentationEditorChanges`: before it, `reported` updates `current` and returns undefined; after it, a changed report is an edit whatever its `initial` flag (view-change rule kept); `loaded` resets it. Update the existing unit tests that report without a gesture. Verified by unit tests: reports before a gesture are quiet, the first report after one is the whole held document (also when flagged initial), a load resets.
- [x] 2.2 Add pure `isEditingKey`, `isEditingPointerTarget`, and `isInEditingRegion` classifiers per design (keys: everything but a non-editing deny-list where text is edited, layout-independent shortcuts; pointer: editing controls, task markers, search-panel replace buttons). Verified by unit tests: navigation, selection, copy, save, close, zoom, find, system keys, and Tab between controls are not edits; typing, deleting words or lines, editing and heading shortcuts (also on non-Latin layouts), CodeMirror line commands, and Space/Enter on a control are; buttons, options, resize handles, replace buttons, and a task item hit on its marker are; text, a task item's text, view toggles, the search panel's find controls, status bar, and preview are not.

## 3. Editor wiring

- [x] 3.1 In `DocumentationEditor`, read keydown, pointerdown, paste, cut, and drop with React capture handlers on the root (portals included) and native `beforeinput` on the root, and call `changes.edited()` for editing gestures. Verified by the e2e spec and the existing typing, task-checkbox, and view-change e2e tests.
- [x] 3.2 Extend the e2e spec: assert `data-dirty="false"` after each open; a portaled block-type menu option as the first gesture is saved; clicking text and pressing arrow keys saves nothing. Verified by `npm run test:e2e`.

## 4. Spec, coverage, validation

- [x] 4.1 Tag the new tests with `// @covers documentation-sidebar-and-editor: Reading a document never rewrites it` or `...: Saving writes the document as the rich text surface holds it`; `node scripts/spec-coverage.mjs` passes.
- [x] 4.2 `openspec validate documentation-open-does-not-save --type change` and `openspec validate --specs` pass (`--all` already fails on main in `add-terminay-bots`, unrelated).
- [x] 4.3 Run `npm run test:documentation`, `npm run test:documentation-soft-line-breaks`, lint, and typecheck; run the documentation e2e specs (`documentation-open-does-not-save`, `documentation-sidebar-editor`, `markdown-opens-documentation`, `documentation-close-save`, `documentation-zoom`) via `npm run test:e2e`; all pass.
- [x] 4.4 Sync the delta into `openspec/specs/documentation-sidebar-and-editor/spec.md` in this pull request (archive the change after merge in its own pull request).
