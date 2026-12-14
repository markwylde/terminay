## 1. Reproduce

- [x] 1.1 Add a test to `packages/server-core/test/macro-template-redos.test.mjs` that renders `echo ${HOME} | awk '{print $1}'` with no values and asserts the text is unchanged, and renders a `<%= cmd %>` interpolation whose value holds the same shell text and asserts it is inserted verbatim; verified by running `node --test --test-force-exit --test-timeout=120000 test/macro-template-redos.test.mjs` on the unchanged build and seeing it fail with `actual: "echo $ | awk ''"`.
- [x] 1.2 Keep the failing command and its output for the pull request's "Reproduction" section; verified by the pull request body quoting the command and the `actual`/`expected` lines.

## 2. Fix the server

- [x] 2.1 Split the combined placeholder pattern into a `{{...}}` pattern and a `{...}` pattern; verified by the reproduction test in 1.1 and the updated cases below passing.
- [x] 2.2 Give `renderSafeEtaTemplate` a literal renderer and have `renderMacroTemplate` substitute `{{...}}` placeholders in the literal segments only, so a value inserted by a placeholder or an Eta tag is never rescanned; verified by the "rendered once" assertion in 1.1 and cases that a value holding `{{...}}` and a value holding `<% ... %>` are inserted verbatim.
- [x] 2.3 Add `renderMacroDuration` (Eta-and-double-brace, then a single-brace pass that skips a match touching another brace) and call it from `parseDelay` in `packages/server-core/src/macroService/runner.ts`; verified by a `test/macro-service.test.mjs` case that runs a `{Delay}` wait through the runner and by `test/macro-template-redos.test.mjs` cases that `{{Delay}}` and `<%= delay %>` durations render.
- [x] 2.4 Make `extractPlaceholders` detect `{{...}}` only in a `type` step and both patterns in a wait step; verified by a case that `echo ${HOME} | awk '{print $1}'` yields no input and an Eta conditional yields no input, while a wait `{Delay}` still yields `Delay`.
- [x] 2.5 Rewrite the existing test "placeholders and empty braces render as before" in `packages/server-core/test/macro-template-redos.test.mjs` for the new contract: `{{ Name }}/{Name}/{  Delay }` renders as `Ada/{Name}/{  Delay }`, `{}/{{}}/{ }/{{ }}` renders as `{}/{{}}/{ }/`, `{{ Name }` stays `{{ Name }`, and a type step with `{{ Name }} {Delay} {} { }` produces only the `Name` input; verified by that file passing.
- [x] 2.6 Add an automation-executor case for `writeText` whose text holds shell single braces and an Eta value with braces; verified by `test/automation-executor.test.mjs` passing and the bytes handed to the write boundary being the literal text.

## 3. Keep the Macros window in step

- [x] 3.1 Apply the same single-pass literal substitution to `renderMacroTemplate` in `src/macroSettings.ts`; verified by `npm run test:macro-preview` passing and a new case that a value containing `{{...}}` is inserted verbatim.
- [x] 3.2 Use the same shell-text case in both the server and window suites; verified by both suites containing the case and passing.
- [x] 3.3 Add the modified-requirement coverage tags: `// @covers macros: Eta template syntax for type steps`, `// @covers macros: Wait step durations in seconds` and `// @covers macros: Field detection from steps` above the corresponding cases; verified by `node scripts/spec-coverage.mjs` passing.

## 4. Check

- [x] 4.1 Run server-core's bounded suite (`npm test` in `packages/server-core`), then `npm run lint`, `npm run typecheck:workspaces` and a targeted `tsc --noEmit` of `src/macroSettings.ts`; verified by all passing.
- [x] 4.2 Run `node scripts/spec-coverage.mjs`; verified by the three `macros` requirements this change modifies each having a tagged test and no unknown tag.
- [x] 4.3 Run `openspec validate --all`; verified by this change validating and every remaining failure being in another change that fails the same way without this change.
- [x] 4.4 Open the pull request and read every Gitea commit status on its head back; verified by every status on PR #1221's head `e51cec2cd` being `success` (30/30), read with `~/work/terminay-bin/pr-wait-ci.sh`.
- [x] 4.5 After the pull request merges, archive the change on its own branch (`issue-1057-archive-macro-single-brace-placeholders`) so its delta folds into `openspec/specs/macros/spec.md`; verified by `openspec validate --all --archived` passing. The maintainer merges; this change never merges its own pull request.
