## 1. Reproduce the race

- [x] 1.1 Add `scripts/settings-load-revision.test.mjs`, driving the macro
  library hook (the reader behind the Command Bar's macro list) and the server
  terminal-settings client so a change event arrives before the initial read
  resolves. Verified by running it against the unchanged code and seeing both
  cases fail with the older revision winning (`1 !== 5` for macros,
  `'bar' !== 'block'` for settings).
- [x] 1.2 Cover the remaining cases the fix claims: a different server starting
  a fresh series, an update and a reset older than a newer change, a state with
  no revision, and a read that fails after a newer change. Verified by all nine
  cases passing.
- [x] 1.3 Add the test to the fast gate in `package.json`. Verified by the test
  name appearing in the `smoke` script and the file running under `node --test`.

## 2. Fix the macro library hook

- [x] 2.1 In `src/hooks/useMacroSettings.ts`, keep the newest revision seen in a
  ref and ignore a library older than it, resetting the series when the client
  changes. Verified by the change-before-read and different-server cases
  passing.
- [x] 2.2 Skip the load-error branch when a newer change has already applied.
  Verified by the failed-read case passing.

## 3. Fix the server terminal-settings client

- [x] 3.1 In `src/hooks/useTerminalSettings.ts`, record the newest server
  revision and ignore a read, write, reset, or change event older than it.
  Verified by the change-before-read, update, and reset cases passing.
- [x] 3.2 Keep a state without a revision applied without lowering the newest
  revision seen. Verified by the no-revision cases passing.
- [x] 3.3 Resolve with the current state instead of rejecting when a read fails
  after a newer change. Verified by the failed-read case passing.

## 4. Verify and ship

- [x] 4.1 `npx biome lint` and `npx tsc --noEmit -p tsconfig.json` report no
  error in the changed files.
- [x] 4.2 `openspec validate --all` passes for the change and the main specs.
- [x] 4.3 Open the pull request and confirm every CI status is `success` or
  `skipped`.
- [ ] 4.4 After the pull request merges, archive the change in a follow-up pull
  request so its deltas fold into the main specs.
