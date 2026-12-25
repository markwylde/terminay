## 1. Documents

- [x] 1.1 Write `docs/security/remote-access-trust-model.md`, citing shipped code, reconciling ADR-0011, 0230 and 0231, labelling #1632 and #1633 as pending. Verify: the path check passes.
- [x] 1.2 Write `docs/security/release-integrity.md`: per-OS trace, release checklist, automated and operator-only checks, unknowns. Verify: the path check passes.
- [x] 1.3 Link both from `docs/product-overview.md`. Verify: the two link targets exist.

## 2. Checks

- [x] 2.1 Add `scripts/release-assurance.test.mjs` with a `@covers` test per requirement, each also run against a broken copy, and add it to `test:release-config`. Verify: `npm run test:release-config` passes.
- [x] 2.2 Count `docs/security/` as code in `scripts/ci-change-scope.mjs`. Verify: the change-scope and docs-only gate tests pass.
- [x] 2.3 Sync the deltas into `openspec/specs/`. Verify: `openspec validate --all` and `node scripts/spec-coverage.mjs` pass.

## 3. Private material

- [x] 3.1 Post the evidence matrix, findings and independent-review scope on the pull request. Verify: the PR shows them; no committed file contains them.

## 4. Validation

- [x] 4.1 Verify: `openspec validate --all`, `node scripts/spec-coverage.mjs`, lint.
