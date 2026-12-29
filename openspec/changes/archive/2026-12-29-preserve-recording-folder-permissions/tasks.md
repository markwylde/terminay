## 1. Regression and implementation

- [x] 1.1 Add and run the Server recording-start and Desktop startup and recording-start tests on unchanged production code. Verify each fails with actual mode `0700` and expected mode `0775`.
- [x] 1.2 Apply creation-only directory modes and validate the date directory before opening a cast in `storage.ts` and `electron/recording/service.ts`. Rebuild with `npx turbo run build --filter=@terminay/server-core...` and rerun the unchanged regressions with bounded `node --test`.
- [x] 1.3 Exercise existing date-directory writes, shared roots reached through links, private output under a newly created nested root, and rejection of a date directory resolving outside the root. Run the bounded Server and Desktop recording suites.

## 2. Verification

- [x] 2.1 Verify lint and TypeScript checks. Verify the delta against the implementation, sync the recording spec, and run `openspec validate --all` and `node scripts/spec-coverage.mjs`.
