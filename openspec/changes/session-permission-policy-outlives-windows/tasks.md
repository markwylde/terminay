## 1. Reproduce

- [x] 1.1 Add `apps/terminay-desktop/test/window-permission-policy.test.mjs` and the fake Electron fixture it aliases. It bundles the real `electron/serverUiHost.ts` and `electron/sessionSecurity.ts` with esbuild, binds server UI windows on a shared fake session, and checks: after Settings closes the main window is denied every permission; while bound, the main window's audio-only request is allowed and Settings' is denied; an unsecured session stays deny-all after its window closes. Verified: on unchanged code all three tests fail for the issue's reasons (granted after close; dictation audio denied while bound).

## 2. Fix

- [ ] 2.1 In `electron/sessionSecurity.ts`, add `secureSessionPermissions(session, policy = deny-all)` that installs both handlers once per session, and have `secureSession` call it. Verified by the reproduction test and `scripts/session-security.test.mjs`.
- [ ] 2.2 In `electron/serverUiHost.ts`, replace the deny-all handlers and the `permission-handlers` lifecycle resource with `secureSessionPermissions(targetSession)`. Verified by the reproduction test passing.
- [ ] 2.3 Invert the `setPermission*Handler(null)` source assertions in `apps/terminay-desktop/test/document-lifecycle.test.mjs`: binding never clears handlers and goes through `secureSessionPermissions`. Verified by bounded `node --test`.

## 3. Validate

- [ ] 3.1 Build the desktop package's dependencies, then run its bounded `node --test` suite, `scripts/session-security.test.mjs`, lint and typecheck; all pass. Verified by command output.
- [ ] 3.2 `openspec validate session-permission-policy-outlives-windows --type change` passes. Verified by command output.
- [ ] 3.3 After the PR is opened, every Gitea commit status on its head is `success` or `skipped`. Verified with `~/work/terminay-bin/pr-wait-ci.sh`.
