## 1. Reproduce

- [x] 1.1 Add two #1068 tests to `src/importExport/importExport.test.ts` (an automation in a discovered zsh exported, imported and applied; macro field values and environment variables keyed `id`/`revision`/`cursor`) and run them on unchanged code. Verified: `npm run test:import-export` fails both, with `"Morning standup" names "zsh", which is not in the bundle.` and `"Fish" carries a server id or revision (id)`.

## 2. Built-in shell profile references

- [x] 2.1 Add `builtInShellProfile` to `ReferenceKind`; `automationToPortable` writes `builtInShellProfile` for a `system` or `discovered` profile and `shellProfile` for a custom one; `referencesOf` returns both. Verified by the round-trip test exporting no profile id and a System default test.
- [x] 2.2 `decodeBundle` and `withDependencies` look up only macro and custom shell profile references; `validatePortable` bounds `builtInShellProfile` and refuses an action carrying both kinds. Verified by the round-trip test, a missing-custom-profile refusal, and a both-kinds assertion.
- [x] 2.3 The shell profile column snapshot lists built-in profiles; `buildPlan` binds a built-in reference by folded name to exactly one of them, otherwise blocks naming the profile (none, several, unreadable column; a custom profile never satisfies it); `automationDraft` writes it as `shellProfileId`. Verified by tests for each case.
- [x] 2.4 `encodeBundle` writes version 2 when any item carries a built-in reference, else 1; `decodeBundle` accepts 1 and 2. Verified by version assertions in the tests and the existing `version 3`-style refusal.

- [x] 2.5 Read built-in profiles from the catalogue alone (`ColumnSnapshot.builtInShellProfiles`), and have `reviewWarnings` warn when the bound built-in profile is unavailable. Verified by tests for a failing custom detail read and an unavailable System default.

## 3. Structural forbidden-field check

- [x] 3.1 Replace the recursive `rejectIds` with a shallow check at each kind's structural positions. Verified by the user-keyed-maps test passing while structural ids (a macro field `id`, an action `shellProfileId`) and the existing refusal test still throw.

## 4. Check

- [x] 4.1 `npm run test:import-export`, `npm run lint`, and root `npx tsc --noEmit` (after `npx turbo run build`) pass. Verified by exit status.
- [x] 4.2 `openspec validate bundle-import-shell-profile --type change --no-interactive` passes, and `openspec validate --all --no-interactive` reports no failure in this change. Verified by their output.
