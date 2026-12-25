## 1. Reproduce

- [x] 1.1 Add ownership and changed-id tests to `packages/server-core/test/extension-identity-conflict.test.mjs` (`@covers` both requirements); build and see them fail on unchanged code

## 2. Fix

- [x] 2.1 Add the `retained` claim to the registry types, keep it through every registry write, validate it on read; verified by tests for a malformed claim and a claim surviving later writes
- [x] 2.2 Record the claim on uninstall and built-in retirement (none for a record with no slot); verified by tests for both and for an upload-only owner
- [x] 2.3 Refuse a mismatched claim and a changed id before the probe; verified by 1.1 passing after a rebuild

## 3. Verify

- [x] 3.1 Sync the requirements into `openspec/specs/extension-platform/spec.md`; `node scripts/spec-coverage.mjs` and `openspec validate --all` pass (archive later with `--skip-specs`)
- [x] 3.2 Server-core extension tests pass under `node --test --test-force-exit --test-timeout=120000`; server-core typecheck and lint pass
