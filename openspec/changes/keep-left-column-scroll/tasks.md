## 1. Reproduce

- [x] 1.1 Add `e2e/sidebar-scroll-kept.spec.ts`. Verified with
  `npm run test:e2e -- e2e/sidebar-scroll-kept.spec.ts` on unchanged code: it
  fails, the tree's `scrollTop` is 0 after the click, expected 157.

## 2. Fix

- [x] 2.1 Add the column's scroll memory and keep one per server and project.
  Verify: 1.1 passes under `npm run test:e2e`.
- [x] 2.2 Keep the tree's open checks lists in that memory. Verify: its case in
  2.3 passes.
- [x] 2.3 Add `scripts/folders-column-scroll.test.mjs` for late content, user
  input and the time limit, and register it in a `test:scripts` entry. Verify:
  it and `scripts/script-test-reachability.test.mjs` pass.

## 3. Spec and checks

- [x] 3.1 Verify: `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`,
  `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.

## 4. Pull request and CI

- [ ] 4.1 Push to `origin` and open the pull request with `tea`; read back every
  status. Verify: each is `success` or `skipped`.
