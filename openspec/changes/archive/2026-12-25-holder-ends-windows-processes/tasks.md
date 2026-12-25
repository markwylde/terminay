# Tasks

## 1. Reproduce

- [x] 1.1 Drive the unchanged holder with `packages/server-core/test/session-holder-windows-kill.test.mjs`; verified by it failing.

## 2. Fix

- [x] 2.1 Add the internal helper `createPtyKill` in `packages/server-core/src/terminalService/ptyKill.ts` and use it from `createNodePtyFactory`; verified by `node-pty-adapter.test.mjs` passing after a build.
- [x] 2.2 Use it for every kill in `SessionHolder`, with a `platform` option; verified by the reproduction test and `session-holder.test.mjs` passing after a build.

## 3. Verify

- [x] 3.1 Sync the requirement into `openspec/specs/server-runtime-and-protocol/spec.md`; verified by `node scripts/spec-coverage.mjs` passing with the `// @covers` tests.
- [x] 3.2 Run the server-core suite, typecheck, lint and `openspec validate --all`; verified by all passing.
