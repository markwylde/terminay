## 1. Reproduce

- [x] 1.1 Add `scripts/folder-task-label-links.test.mjs`: bundle the real `taskView.tsx` with a tiny React stand-in and stubbed design-system parts, call `TaskRow`, and drive the row's `onClick`/`onAuxClick` with a synthetic anchor and click while reading the label's rendered HTML. Cases: a linkified external URL, a Markdown external link, a relative link, a credentialed external URL, an empty link, a fragment link, a folder-task label (inside the open-file button), and a middle, modifier and right click. Each click test reads the handler and fails when it is absent, including the right-click test. Mark one test `// @covers file-explorer-and-folder-tabs: Markdown task surfaces`. Verify: on the unchanged code every click case except the right-click assertion fails because the row has no click handler (`node --test --test-force-exit --test-timeout=120000 scripts/folder-task-label-links.test.mjs`).

## 2. Implementation

- [x] 2.1 Add `src/components/file-viewer/linkNavigation.ts` exporting `handleContentLinkClick(event, { localLinks?, allowFragments? })`: ignore any button but primary or middle, prevent the default for every link that is not a fragment or an empty `href` (both of which it also prevents when `allowFragments` is false), open a URL only when it parses as a credential-free `http:`/`https:` URL through `openExternalUrl`, and open a resolved `file://` link through the `terminay-open-file` event only when local links are on. Verify: `scripts/markdown-preview-link-navigation.test.mjs` still passes unchanged.
- [x] 2.2 Import the shared handler in `src/components/file-viewer/preview/MarkdownPreview.tsx`, replacing the local `handlePreviewClick`, with `{ localLinks }` and the default `allowFragments`. Verify: `scripts/markdown-preview-link-navigation.test.mjs` and `scripts/markdown-preview-local-urls.test.mjs` pass.
- [x] 2.3 In `src/components/file-viewer/tasks/taskView.tsx`, wire the row `<li>` in `TaskRow` to the shared handler with `{ allowFragments: false }` on `onClick` and `onAuxClick`, so both the plain and the open-file-button rows are covered. Verify: `scripts/folder-task-label-links.test.mjs` passes for every case.
- [x] 2.4 Add `scripts/folder-task-label-links.test.mjs` to the `test:documentation` script in `package.json`. Verify: `npm run test:documentation` includes and passes it.
- [x] 2.5 Run `npx biome lint` on the changed files and fix anything it reports. Verify: the files are clean.
- [x] 2.6 Update `src/components/file-viewer/grantTab.test.ts`, whose source-text assertion reads the preview's click interception, to read `src/components/file-viewer/linkNavigation.ts` and to assert the preview passes `{ localLinks }`. Verify: `npm run test:documentation` passes.
- [x] 2.7 Extend `scripts/markdown-preview-link-navigation.test.mjs` with an empty `href` and a credentialed URL, the two links the shared handler now refuses for the preview. Verify: the suite passes and both cases assert the click is intercepted and nothing opens.
- [x] 2.8 Guard the folder task label's open-file gesture so a link activation opens the link only and not the document: return early from the open-file button's double-click when `(event.target as Element).closest('a')` is a link in the label, and cover it in `scripts/folder-task-label-links.test.mjs` (a link activation opens no document; the open gesture on plain label text still opens the document). Verify: the new cases pass and fail without the guard.

## 3. Verification

- [x] 3.1 Run the affected suites: `node --test --test-force-exit --test-timeout=120000 scripts/folder-task-label-links.test.mjs scripts/markdown-preview-link-navigation.test.mjs scripts/markdown-preview-local-urls.test.mjs`. Verify: all pass.
- [x] 3.2 Run `openspec validate task-label-links-stay-in-app` and `openspec validate --all`. Verify: no error in this change.
- [x] 3.3 Run `node scripts/spec-coverage.mjs`. Verify: the change adds no new uncovered requirement and no tag naming no requirement.
- [x] 3.4 After this pull request is merged, sync the change's spec delta into `openspec/specs/file-explorer-and-folder-tabs/spec.md` in the archive pull request the operator's workflow opens on branch `issue-1035-archive-task-label-links-stay-in-app` (opened with `tea`, never merged by the agent). Verify: `openspec validate --all --archived` passes after archiving.

## 4. Pull request

- [x] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request with `tea`, with `Closes #1035` and a Reproduction section showing the before/after test output. Do not merge.
- [x] 4.2 Read back every commit status on the head SHA with the Gitea CI tooling and fix failures until each is `success` or `skipped`, resolving merge conflicts against `origin/main` before each push. Verify: the final status list is green.
