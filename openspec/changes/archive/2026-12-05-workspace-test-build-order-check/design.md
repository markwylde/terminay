## Context

`npm run test:workspaces` runs `turbo run test:ci --concurrency=2`; the "Workspace tests" job runs it beside, not after, "Build, lint, and unit tests" (ADR-0036). A package's `test:ci` waits for `^build` (builds of the packages it declares) and its own `build`, plus per-package edges in `turbo.json`. Tests import other packages' `dist/` by package name (exports resolve to `dist/`) or by relative path (`../../client-core/dist/index.js`), and some import helpers from other packages' `test/` trees. When nothing orders the producing build before the test, the test passes or fails by schedule (issue #905).

`scripts/check-workspace-boundaries.mjs` already parses sources with `typescript-api`, but only `src/`, and knows nothing about turbo.

## Goals / Non-Goals

**Goals:**
- Fail deterministically, before any workspace test runs, when a test's import has no build-order edge.
- Judge waits with turbo's own resolved graph, so `^build`, transitive edges and per-package overrides count exactly as turbo runs them.
- Name the file, import, test task and missing task.

**Non-Goals:**
- Imports built from computed strings, or packages reached by spawning a child process.
- Root `scripts/*.test.mjs` (not turbo tasks) and tasks other than `test:ci`.
- The boundary check's rule that source dependencies are declared; tests may keep importing undeclared packages as long as the wait exists.

## Decisions

1. **Graph from `turbo run test:ci --dry=json`.** Each task lists resolved `dependencies`; the check takes the transitive closure of `<pkg>#test:ci`. Alternative: re-implement `dependsOn` semantics from `turbo.json` — rejected, it would drift from turbo. The local `node_modules/.bin/turbo` binary is run directly (no `npx`, and turbo 2 runs no daemon for `turbo run`) with a 60-second timeout, `--cache=local:rw`, and the remote-cache variables (`TURBO_TOKEN`, `TURBO_TEAM`, `TURBO_API`, `TURBO_REMOTE_CACHE_SIGNATURE_KEY`, `TURBO_REMOTE_ONLY`) removed, so it never reaches the remote cache even on a machine logged in with `turbo login`; it runs turbo's own Node entry (`node_modules/turbo/bin/turbo`) with `process.execPath`, so no shell or `.cmd` shim is involved on Windows. Missing or malformed `tasks[].taskId`/`dependencies`, or a package with a `test:ci` script but no `test:ci` node, fails the check.
2. **Producing task and its outputs.** `<name>#build` if the manifest has a `build` script, else `<name>#compile`, else none. Output globs come from `turbo.json`: `<name>#<task>` first, else `<task>`; a leading `./` is normalised and `!` globs are ignored. An import counts only when it resolves into those outputs, so reading `extensions/builtin-agents/package.json` or an export that points at `src/` needs no wait.
3. **Which packages and files.** Packages without a `test:ci` script are skipped (turbo still lists a `<NONEXISTENT>` node for them). Workspace patterns `dir/*` and literal paths are supported; any other glob, and any `!` exclusion, is refused rather than silently ignored. Only discovered workspace directories nested inside a package are left out of its scan; a `test/package.json` does not hide its directory. Entry files are JS/TS source files (`.js .jsx .mjs .cjs .ts .tsx .mts .cts`) under `test/`, `tests/` or `__tests__`, or named `*.test.*`/`*.spec.*`, skipping `node_modules` anywhere and generated directories (`dist`, `build`, `release`, ...) only at the package root, so `test/build/` is still scanned. Imports that resolve to a source file outside a build output are followed, whether in the same package, another package (server-core's real-display tests import remote-desktop's `test/support`), the repository root (server tests import `scripts/build-ui-bundle-manifest.mjs`), or reached through a package-name export; their imports are charged to the test task. A relative `.js` specifier that does not exist resolves to the `.ts`/`.tsx`/`.mts` file beside it.
4. **Resolution.** Package-name specifiers resolve through the target's `exports` as Node does: string shorthand, top-level and nested conditions taken in the map's own key order, arrays, and `*` patterns chosen by specificity. ESM forms (`import`, `import()`, `import.meta.resolve()`) accept `import`, `module-sync`, `node`, `default`; CommonJS forms accept `require`, `module-sync`, `node`, `default`. Resolved targets, like relative specifiers, gain a source extension or a `.ts` twin when the named file does not exist. A directory import of an output (`../b/dist`) counts even when the directory has not been built. A `file:` URL Node could not load is skipped. No exports map: `module`, `main`, or `index.js`. A specifier the map does not resolve counts as needing the build (conservative). Counted forms: static imports and re-exports, `import x = require()`, `import()`, `require()`, `require.resolve()`, `import.meta.resolve()`, and calls or `.resolve()` on a `createRequire(...)`/`module.createRequire(...)` result. `import type`/`export type` and `path.resolve`/`Promise.resolve` are not imports. `import { type X } from 'pkg'` is: under `verbatimModuleSyntax`, strip-types keeps `import {} from 'pkg'`.
5. **Self-imports count.** A test importing its own package's output needs its own producing task; for `build` packages the default `test:ci` already waits, but a `compile` package whose override forgot `compile` is caught.
6. **Where it runs.** First in `test:workspaces` (`node scripts/check-test-build-order.mjs && turbo run test:ci --concurrency=2`), so it gates the "Workspace tests" job and `npm run test:ci` before any test, needs no build, and fails in seconds. Rejected: `smoke:workspaces`, which runs after the full app build at the end of the parallel "Build, lint, and unit tests" job and would not stop workspace tests. The workflow file and the jobs' split of `test:ci` (asserted by `scripts/provider-portable-ci.test.mjs`) are unchanged.
7. **Pure core, thin CLI.** `findTestBuildOrderViolations({ root, records, graph, taskOutputs })` takes the graph as data, so unit tests use fixture workspaces and hand-written graphs.

Boundary: build tooling only. No renderer, preload, server, protocol or security boundary is crossed.

## Risks / Trade-offs

- [Turbo's dry-run JSON changes on upgrade] → Fail closed, and a repository test runs the real dry run.
- [Dynamic or spawned imports escape the scan] → Accepted; named in Non-Goals.
- [Wide entry matching flags a file `test:ci` never runs] → Only imports into build outputs count. A needless edge can serialise builds or, between test tasks, risk a cycle; prefer moving or fixing the stray file over adding an edge that only satisfies the check.

## Migration Plan

Land the check together with the `@terminay/desktop#test:ci → @terminay/web#build` edge so `main` stays green. Rollback is removing the check from `test:workspaces`.

## Open Questions

None.
