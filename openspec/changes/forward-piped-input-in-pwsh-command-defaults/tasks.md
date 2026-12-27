## 1. Reproduce

- [x] 1.1 Add a `pwsh` test piping into a defaulted command; verified failing on unchanged code

## 2. Fix

- [x] 2.1 Forward `$input` in `terminay.ps1` when `ExpectingInput`; verified by the 1.1 test passing
- [x] 2.2 Add an untagged script-text test that runs without `pwsh`, and a bash piped-input test; verified by both passing
- [x] 2.3 Sync the requirement into the main spec; verified by `node scripts/spec-coverage.mjs`

## 3. Check

- [x] 3.1 Dependency build, typecheck, lint, server-core tests with `pwsh` on PATH (not skipped), `spec-coverage.mjs` and `openspec validate --all`; verified by exit status 0
