## 1. Reproduce

- [x] 1.1 Add `test/trust-gate.test.mjs`: a project shipping `node_modules/typescript/lib/tsserver.js` and no opt-in must launch the bundled tsserver. Verified: fails on unchanged code with "launched the project's own tsserver", passes after the fix.

## 2. Resolution and opt-in

- [x] 2.1 `bundledTypeScript()` checks the bundled `tsserver.js` is a regular file and its `package.json` has a valid bounded version, and throws otherwise. Verified: unit test with a broken TypeScript layout.
- [x] 2.2 `resolveTypeScript(root, { allowProjectTypeScript })` returns bundled unless allowed; when allowed, uses the real path of `tsserver.js` only if it is a regular file named `tsserver.js` inside the real root and its `package.json` is a regular file inside the root with a valid version of ≤64 chars. Verified: unit tests for default, opted-in, symlinked `node_modules/typescript` outside the root, symlinked `tsserver.js` outside the root, `tsserver.js` linking to another file name inside the root, directory named `tsserver.js`, missing/invalid/overlong version.
- [x] 2.3 `isProjectTypeScriptAllowed(configurationDirectory, root)` enforces the file rules in design decision 2 with `realpathSync.native`. Verified: unit tests for listed root, symlink alias, unlisted root, missing file, invalid JSON, wrong shape, one bad entry beside a good one, >256 entries, >64 KiB, relative entry, config directory inside the project, opt-in file linking into the project or outside the config directory.
- [x] 2.4 `createTypeScriptLanguageServer({ configurationDirectory })` is registered by `activate` with `context.paths.configuration`; every launch sets `disableAutomaticTypingAcquisition: true`. Verified: unit test that activates with a real configuration directory holding an opt-in and launches through the registered runtime; launch assertions on the option.

- [x] 2.5 `assertProjectOutsideExtension` refuses a launch whose real project root is or contains the extension's install; the opt-in file must have a single hard link (code review). Verified: unit tests for the package root and its parent, and for a hard-linked opt-in file.

## 3. Tests against the real server, docs, manifest

- [x] 3.1 Conformance: the existing real-server test runs an un-opted project whose `node_modules/typescript` is a hostile copy (its `tsserver.js` writes a marker) and asserts bundled use, all features, and no marker; a second real-server test opts a project with a real TypeScript copy in and asserts `project typescript`. Verified: `npm test` in the extension passes with both.
- [x] 3.2 Update `resolve.test.mjs` to the new default. Verified: `npm test`.
- [x] 3.3 Update manifest `runtimeNotes` and `README.md` (default, opt-in file location and shape, next-session effect, type acquisition off). Verified: manifest test passes; README reviewed.
- [x] 3.4 Typecheck, lint and package checks: `npm run typecheck` in the extension, `npx biome lint`, and `node --test --test-force-exit --test-timeout=120000 scripts/release-artifact-build-contract.test.mjs`; `scripts/packaged-built-in-extension-runtime.test.mjs` needs packaged Electron resources and runs in CI. Verified: local runs pass; packaged test via PR statuses.
- [x] 3.5 `openspec validate project-typescript-needs-opt-in` and `openspec validate --specs` pass (the `--all` failures belong to other unarchived changes). Verified: command output.
- [x] 3.6 Language E2E (`e2e/file-viewer-language.spec.ts`) passes in CI's sharded Docker E2E. Verified: PR statuses.
