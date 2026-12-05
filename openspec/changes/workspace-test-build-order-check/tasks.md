## 1. Check

- [x] 1.1 Implement `scripts/check-test-build-order.mjs`: the pure core `findTestBuildOrderViolations` (entry files, relative traversal across packages, `.js`→`.ts` resolution, exports resolution, output-glob matching, self-imports, type-only skip, counted call forms, transitive closure) and the CLI (turbo dry run with a 60 s timeout, remote-cache env removed, fail closed on a bad graph). Verified by 3.1.
- [x] 1.2 Add `check:test-build-order` to `package.json`. Verified: on the unchanged repository `npm run check:test-build-order` exits non-zero naming `apps/terminay-desktop/test/server-bundle-host.test.mjs`, `@terminay/web`, `@terminay/desktop#test:ci` and `@terminay/web#build`.

## 2. Reproduce issue #905

- [x] 2.1 Temporarily restore `packages/client-core/test/recordings.test.mjs` from `2a603795^` and remove `@terminay/server-core#build` from `@terminay/client-core#test:ci`; run `npm run check:test-build-order`. Verified: it fails naming that file, `@terminay/server-core`, `@terminay/client-core#test:ci` and `@terminay/server-core#build`. Restore the edge and verify that failure is gone; then remove the restored file. Record the commands and output for the PR's Reproduction section.

## 3. Fix main and test

- [x] 3.1 Add `@terminay/web#build` to `@terminay/desktop#test:ci` `dependsOn` in `turbo.json`. Verified: `npm run check:test-build-order` exits 0.
- [x] 3.2 Add `scripts/test-build-order.test.mjs` with fixture workspaces for every scenario in the delta spec (missing wait, direct wait, transitive wait, relative import into `dist`, compile-built package, self-import, `package.json` read, export to a source file, package with nothing to build, unresolved subpath, cross-package helper, type-only import, package without a `test:ci` script, `path.resolve`/`Promise.resolve` not counted, `import()`/`require()`/`import.meta.resolve()`/`createRequire().resolve()` counted, malformed dry run fails), plus a test that runs the CLI on the repository and expects success. Add it to `test:boundaries`. Verified by `npm run test:boundaries` passing.
- [x] 3.3 Make `test:workspaces` run `node scripts/check-test-build-order.mjs` before `turbo run test:ci --concurrency=2`. Update the `test:workspaces` assertion in `scripts/e2e-container-contract.test.mjs`. Verified by `node --test --test-force-exit --test-timeout=120000 scripts/provider-portable-ci.test.mjs scripts/ci-docs-only-gate.test.mjs scripts/e2e-container-contract.test.mjs` passing and by reading the script.

## 4. Verify

- [x] 4.1 Run `npm run lint`, `npm run check:boundaries`, `npm run test:boundaries`, `npm run check:test-build-order`, and `timeout 900 npx turbo run test:ci --filter=@terminay/desktop`. Verified by clean output.
- [x] 4.2 Run `openspec validate workspace-test-build-order-check` and `openspec validate --all`. Verified by the output.
