## 1. Reproduce

- [x] 1.1 Add a failing test of two overlapping upserts with `expectedRevision: 0`; verify it fails on unchanged code

## 2. Fix

- [x] 2.1 Apply macro commands through a promise queue; verify the reproduction test passes
- [x] 2.2 Share one in-flight load and assign the state only after its writes; verify with tests for a save during the normalising write, one backend read for two loads, and retry after a failed load
- [x] 2.3 Cover the remaining scenarios (no expected revision, failed write, repeated `commandId`, rejected command), tagged `// @covers macros: Server-owned revisioned macro persistence`; verify `node scripts/spec-coverage.mjs` and `openspec validate --all`
