## 1. Close on the server first

- [x] 1.1 Add `scripts/popped-out-last-project-close.test.mjs` and see it fail on unchanged code. Verify: the only call made is `window.close`.
- [x] 1.2 In `useProjectCollection`, close the project on the server, then remove the emptied view and close the window. Verify: the new test passes, covering the order, cancel, a refused close and a refused view removal.

## 2. Checks

- [x] 2.1 `npm run lint`, `tsc --noEmit`, the `scripts/*.test.mjs` that read the collection (bounded `node --test`), `node scripts/spec-coverage.mjs` and `openspec validate --all` pass.
