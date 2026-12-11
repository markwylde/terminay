## 1. Reproduce

- [x] 1.1 Add `apps/terminay-desktop/test/window-permission-policy.test.mjs` and the fake Electron fixture it aliases. It bundles the real `electron/serverUiHost.ts` and `electron/sessionSecurity.ts` with esbuild, binds server UI windows on a shared fake session, and checks that after Settings closes the main window is denied everything but its own audio capture, that dictation's audio is allowed while the window is bound, and that an unsecured session stays deny-all after its window closes. Verified: on unchanged code all three tests fail for the issue's reasons (granted after close; dictation audio denied while bound).

## 2. Fix

- [x] 2.1 In `electron/sessionSecurity.ts`, add `secureSessionPermissions(session, policy = deny-all)` that installs both handlers once per session, and have `secureSession` call it. Verified by `scripts/session-security.test.mjs`.
- [x] 2.2 In `electron/serverUiHost.ts`, replace the deny-all handlers and the `permission-handlers` lifecycle resource with `secureSessionPermissions(targetSession)`. Verified by the reproduction test passing.
- [x] 2.3 Move the primary-window policy into `sessionSecurity.ts` as `trustedAudioCapturePolicy(isTrustedWindow)`, requiring `details.isMainFrame === true`, a requesting origin equal to the main frame's, and audio-only `mediaType`/`mediaTypes`, denying malformed details; build `allowPrimaryWindowPermission` in `main.ts` from it. Verified by `scripts/session-security.test.mjs`.

## 3. Tests

- [x] 3.1 Extend the reproduction test to use `trustedAudioCapturePolicy` with Electron's check (`mediaType`) and request (`mediaTypes`) shapes, and cover video and mixed capture, a subframe, a server switch, and checks as well as requests after close on an unsecured session. Verified by bounded `node --test`.
- [x] 3.2 Extend `scripts/session-security.test.mjs` for `secureSessionPermissions` (deny-all default, no download listener, first owner wins over a later `secureSession`) and `trustedAudioCapturePolicy`, and add it to `npm run test:security-boundaries`. Verified by bounded `node --test`.
- [x] 3.3 Update the source assertions that pinned binding's own handlers: `apps/terminay-desktop/test/document-lifecycle.test.mjs`, `scripts/security-privilege-boundary.test.mjs`, `scripts/task20-desktop-security-audit.test.mjs`. Binding never calls `setPermission*Handler` and goes through `secureSessionPermissions`. Verified by bounded `node --test`.

## 4. Validate

- [x] 4.1 Build the desktop package's dependencies, then run its bounded `node --test` suite, `npm run test:security-boundaries`, lint and typecheck; all pass. The task20 desktop audit's permission test passes; its two other failures (navigation regex, dialog calls) fail identically on `origin/main`. Verified by command output.
- [x] 4.2 `openspec validate --all` reports no failures beyond main's baseline. Verified by command output.
- [x] 4.3 After the PR is opened, every Gitea commit status on its head is `success` or `skipped`. Verified with `~/work/terminay-bin/pr-wait-ci.sh`.
- [x] 4.4 After merge, archive the change in its own PR so the delta folds into `openspec/specs/connections-and-client-hosts/spec.md`.
