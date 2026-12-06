## 1. Reproduce the race

- [x] 1.1 Add `scripts/settings-load-revision.test.mjs`, driving the macro hook
  and the server terminal-settings client so a change event arrives before the
  initial read resolves. Verified by running it against the unchanged code and
  seeing both cases fail with the older revision winning (`1 !== 5` for macros,
  `'bar' !== 'block'` for settings).
- [x] 1.2 Add the test to the fast gate in `package.json`. Verified by the test
  name appearing in the `smoke` script and the file running under
  `node --test`.

## 2. Fix the macro library hook

- [x] 2.1 In `src/hooks/useMacroSettings.ts`, keep the newest revision seen in a
  ref and ignore a library older than it, resetting the series when the client
  changes. Verified by task 1.1's macro case passing.
- [x] 2.2 Keep a library without a revision applied unchanged. Verified by the
  existing unavailable-client behaviour and the passing test.

## 3. Fix the server terminal-settings client

- [x] 3.1 In `src/hooks/useTerminalSettings.ts`, record the newest server
  revision and ignore a read, write, reset, or change event older than it.
  Verified by task 1.1's settings case passing.
- [x] 3.2 Keep a state without a revision applied unchanged. Verified by
  `scripts/settings-place-writes.test.mjs` and
  `src/hooks/useTerminalSettings.test.ts` still passing.

## 4. Verify and ship

- [x] 4.1 `npx biome lint` and `npx tsc --noEmit -p tsconfig.json` report no
  error in the changed files.
- [ ] 4.2 `npx @fission-ai/openspec@2.2.0 validate fix-settings-load-revision
  --type change --no-interactive` passes.
- [ ] 4.3 Open the pull request and confirm every CI status is `success` or
  `skipped`.
