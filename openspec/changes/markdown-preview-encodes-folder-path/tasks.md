## 1. Reproduce

- [x] 1.1 Add `scripts/markdown-preview-local-urls.test.mjs`, which renders the real `MarkdownPreview` with hostile, URL-special, ordinary, already-encoded, `&`-containing, POSIX-backslash, Windows drive, drive-root, share and lone-surrogate folder paths. Verified by running it on the unchanged code and seeing the hostile and URL-special cases fail with injected attributes and markup.

## 2. Fix

- [x] 2.1 In `MarkdownPreview.tsx`, build the folder part of a resolved `file://` URL from percent-encoded segments (splitting on `\` and keeping the drive or share root only for a Windows drive or share path, and replacing lone surrogates so encoding cannot throw), HTML-escape that folder part, and append markdown-it's relative part unchanged. Verified by the test in 1.1 passing in full.
- [x] 2.2 Keep the grant-tab contract (`return localLinks ? normalizeRelativeUrls(rendered, basePath) : rendered`) intact. Verified by `src/components/file-viewer/grantTab.test.ts` passing (`npm run test:documentation`).

## 3. Wire into CI

- [x] 3.1 Add the new test file to `npm run test:documentation` (run by `npm run smoke` in CI's fast gate). Verified by `npm run test:documentation` passing locally with the file listed.

## 4. Check

- [x] 4.1 Lint and typecheck pass. Verified by `npm run lint` exiting 0, and by `npx tsc --noEmit -p tsconfig.json` reporting no error in the changed files and the same error list as `origin/main` (the repo has no root typecheck script; the remaining errors come from workspace packages that are not built locally).
- [x] 4.2 `openspec validate markdown-preview-encodes-folder-path` passes. Verified by its output.
- [ ] 4.3 After the pull request is opened, every Gitea commit status on its head is `success` or `skipped`. Verified with `pr-wait-ci.sh`.
