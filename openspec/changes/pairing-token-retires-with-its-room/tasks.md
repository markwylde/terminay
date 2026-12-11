## 1. Reproduce

- [x] 1.1 Add `apps/terminay-server/test/pairing-token-retired.test.mjs`, which runs the compiled CLI. Consume case: start a loopback server, check the pairing token is accepted, enrol a device over loopback HTTP, then check the token gets 401 over HTTP and cannot open the protocol stream while the device ticket can. Locked case (added after code review): send wrong secrets until the room locks, then check the token is refused the same way. Rotate case: start a `--expose direct` server, check the token is accepted, rotate through the approval socket (`op: pairing, rotate: true`), then check the token is refused the same way. Verified: on unchanged code, with the WebRTC runtime staged, both fail with `503 !== 401` (the token passed authentication).
- [x] 1.2 Harden that test: a refused stream must get 401, not just fail to open. Verified by reading the assertions and a bounded run.

## 2. Fix

- [x] 2.1 In `cli.ts`, pass the startup handoff's room id to `createProtocolServer` and set `authTokenAvailable` to "that room is `active` in `remote.pairing`". Verified by both reproduction cases passing with the runtime staged (`node scripts/stage-selected-secure-werift-runtime.mjs --reuse-validated`).
- [x] 2.2 In `LocalUiServer.matchesToken`, treat an exception from `authTokenAvailable`, or any answer but `true`, as unavailable. Verified by task 3.1.

## 3. Coverage

- [x] 3.1 Add `LocalUiServer` cases to `test/local-ui-pairing-authority.test.mjs`, needing no WebRTC runtime: with `authTokenAvailable` returning `false`, or throwing, a loopback peer's pairing token gets 401 over HTTP and on the stream upgrade, and a device ticket is still accepted; when it returns `true`, the token is accepted. Verified by bounded `node --test`.
- [x] 3.2 Add the new test file to the root `npm run test:real-webrtc`, so CI runs its rotate case with the staged runtime; the consume case also runs in the server package's default suite. Verified by `package.json`; CI coverage is checked in 4.3.
- [x] 3.3 Re-run the suites that use the startup token while its room is live, or pair through it: `test/standalone-pixel.test.mjs` and `test/direct-enrollment-approval.test.mjs` (runtime staged), and `scripts/desktop-loopback-standalone-pairing.test.mjs`. All pass. Verified by bounded `node --test --test-force-exit --test-timeout=120000`.

## 4. Validate

- [x] 4.1 `npx turbo run build --filter=@terminay/server...`, the server's postcompile, then the server package's tests (`node --test --test-force-exit --test-timeout=120000 test/*.test.mjs`), lint and typecheck; all pass. Verified by command output.
- [x] 4.2 `openspec validate pairing-token-retires-with-its-room --type change` passes, and `openspec validate --all` reports no failures beyond main's pre-existing baseline. Verified by command output.
- [ ] 4.3 After the PR is opened on Gitea, every commit status on its head is `success` or `skipped`, read back through the Gitea API (`tea`). Verified by the final status list.
- [ ] 4.4 Once the PR is merged, archive this change in its own follow-up PR so its delta folds into `openspec/specs/remote-access/spec.md`. Verified by the archive PR.
