## 1. Reproduce

- [x] 1.1 Add `scripts/markdown-preview-link-navigation.test.mjs`: bundle the real `MarkdownPreview.tsx` with a tiny React stand-in, render a project-root-relative link and a `mailto:` link, and assert the click is intercepted. A second harness is needed because the existing `scripts/markdown-preview-local-urls.test.mjs` renders static markup and cannot drive a click. Verify: on the unchanged code the root-relative and `mailto:` cases fail because the workspace would navigate (`node --test --test-force-exit --test-timeout=120000 scripts/markdown-preview-link-navigation.test.mjs`).

## 2. Implementation

- [x] 2.1 In `src/components/file-viewer/preview/MarkdownPreview.tsx`, replace `normalizeRelativeUrls` with `normalizePreviewUrls(html, basePath, projectRoot, allowLocal)`: rewrite relative `src`/`href` against the file's folder and a leading-`/` reference against the project root, using the URL parser, and keep the result only when the decoded path stays strictly within the project root. Verify: a `file://` href for `[guide](/docs/x.md)`, and the attribute removed for `/../outside.md` and `/..%2F..%2Fetc%2Fpasswd`.
- [x] 2.2 In `handlePreviewClick`, prevent the default for every link except a fragment, route credential-free http(s) externally and `file://` links to `terminay-open-file`, ignore any button other than primary or middle, and wire it to `onClick` and `onAuxClick`. Keep a grant tab (`localLinks` off) opening nothing. Verify: the new test passes for root-relative, relative, external, `mailto:`, protocol-relative, escape, root-only, fragment, middle-click, right-click and grant-tab cases.
- [x] 2.3 Pass `projectRoot` from `FilePanel` through `PreviewViewer` to `MarkdownPreview`. Verify: the file viewer still renders and `npx tsc --noEmit -p tsconfig.json` reports no error in the changed files.
- [x] 2.4 Update `src/components/file-viewer/grantTab.test.ts` for the new click-handling shape, and `scripts/markdown-preview-local-urls.test.mjs` for project-root resolution, confinement and protocol-relative expectations. Verify: both pass.
- [x] 2.5 Add `scripts/markdown-preview-link-navigation.test.mjs` to the `test:documentation` script in `package.json`. Verify: `npm run test:documentation` includes and passes it.
- [x] 2.6 Run `npx biome lint` on the changed files and fix anything it reports. Verify: the files are clean.
- [x] 2.7 Fold in the code review: check the decoded, `..`-resolved path so an encoded separator or `%2e%2e` climb cannot bypass confinement; drop a reference left outside the root (and every project reference in a grant tab) instead of leaving it to load from the app origin; guard the handler to primary/middle buttons. Verify: the new tests for the encoded climb, the root-only link, the grant-tab asset and the right-click pass.

## 3. Verification

- [x] 3.1 Run the affected unit suites: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/components/file-viewer/grantTab.test.ts scripts/markdown-preview-link-navigation.test.mjs scripts/markdown-preview-local-urls.test.mjs`. Verify: all pass.
- [x] 3.2 Run `openspec validate markdown-preview-links-stay-in-app` and `openspec validate --all`. Verify: no error in this change.
- [x] 3.3 Extend `e2e/file-viewer-modes.spec.ts`: open a Markdown preview that links a project-root-relative path, activate the link, and assert the target opens and the workspace did not navigate. Verify: `npm run test:e2e` passes for that spec.
- [ ] 3.4 Sync the change's spec delta into `openspec/specs/file-viewer/spec.md` when the change is archived (its own pull request, never merged by the agent). Verify: `openspec validate --all --archived` passes after archiving.

## 4. Pull request

- [ ] 4.1 Commit, push the branch to `origin` (Gitea) and open a pull request with `tea`, with `Closes #778` and a Reproduction section showing the before/after test output and inline screenshots. Do not merge.
- [ ] 4.2 Read back every commit status on the head SHA with the Gitea CI tooling and fix failures until each is `success` or `skipped`, resolving merge conflicts against `origin/main` before each push. Verify: the final status list is green.
