## 1. Reproduce

- [x] 1.1 Add `e2e/fixtures/settings-dictation-install.html` and `settings-dictation-install-main.tsx`, rendering the real Settings window against a fake server whose status polls and install answer when the test says. Verified: the page shows "Install engine and model" on the server's AI page.
- [x] 1.2 Add `e2e/settings-dictation-install.spec.ts` covering progress during setup, a late poll after a ready install, a late poll after a failed install, closing Settings mid-install, and moving to another server mid-install. Verified: `npm run test:e2e -- e2e/settings-dictation-install.spec.ts` on unchanged code fails the three bug tests for the issue's reasons; output kept for the PR's "Reproduction" section.

## 2. Fix

- [x] 2.1 Hold one status source (first load or install) in a ref; only the current source writes status, and poll answers are dropped once their install has answered. Chain polls so each is sent after the last answered. Verified: both late-poll tests pass and the progress test still passes.
- [x] 2.2 End the source in the cleanup of an effect keyed on `serverAiClient` (clear its poll, busy state and shown status), and turn Install off while the server reports an install this page did not start. Verified: the unmount and server-switch tests pass.

## 3. Check

- [x] 3.1 `npm run lint` (Biome, which also covers `e2e/`) and `npx tsc -p tsconfig.json --noEmit` pass. Verified by exit status.
- [x] 3.2 `npm run test:e2e -- e2e/settings-dictation-install.spec.ts` passes. Verified by its output, recorded in the PR under "Reproduction".
- [x] 3.3 `openspec validate fix-late-dictation-install-status-poll` passes.

## 4. Deliver

- [ ] 4.1 Open the PR on origin with `tea` ("Closes #751") and read back every CI status until each is `success` or `skipped`.
