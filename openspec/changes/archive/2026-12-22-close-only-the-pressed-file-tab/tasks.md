## 1. Reproduce

- [x] 1.1 Add `e2e/file-tab-close-scope.spec.ts` (tab close button and compact switcher) tagged `@covers`; verified by `npm run test:e2e -- file-tab-close-scope` failing on unchanged code

## 2. Fix

- [x] 2.1 Add `src/workspace/windowPanelIds.ts` with a unit test listed in `package.json`; verified by `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types`
- [x] 2.2 Take file, folder and forge item panel ids from it in `src/App.tsx`; verified by `npm run test:e2e -- file-tab-close-scope` passing
- [x] 2.3 Verify with `openspec validate --all`, `node scripts/spec-coverage.mjs` (requirement removed from `openspec/coverage-gaps.json`), `npx tsc --noEmit` and `npm run lint`
