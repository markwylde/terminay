## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/extension-identity-conflict.test.mjs` (running and stopped owner, `@covers` the new requirement); build with `npx turbo run build --filter=@terminay/server-core...` and see it fail on unchanged code

## 2. Fix

- [x] 2.1 Move the ownership check in `installer.ts` ahead of the receipt, probe and slot rename; verified by 1.1 passing after a rebuild

## 3. Verify

- [x] 3.1 Sync the requirement into `openspec/specs/extension-platform/spec.md`; `node scripts/spec-coverage.mjs` and `openspec validate --all` pass (archive later with `--skip-specs`)
- [x] 3.2 Server-core extension tests pass under `node --test --test-force-exit --test-timeout=120000`; server-core typecheck and lint pass
