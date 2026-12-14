## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/app-window-rehome.test.mjs`: a composed server with a workspace opens a window for a terminal in project A, moves the terminal to project B with a real `workspace.command` `panel.move`, reattaches the controller, and sends a window message and a mirror publish. Verify: on unchanged code it fails with `forbidden` / `not-controller`.

## 2. Follow the move

- [x] 2.1 Add `AppWindowService.rehomeSession(sessionId, targetProjectId)`: move the session's windows, abandon a pending upload, abort a message waiting for approval through a per-window abort signal, drop held view responses and unsent model context, persist and publish. Verify: unit tests in `app-windows.test.mjs` show `list()` and the stored record carry the new project, a same-project re-home publishes nothing, a pending upload's files are removed and `sending` is cleared, and a message waiting on approval rejects without typing.
- [x] 2.2 Keep each mirror watcher's claims and add `AppWindowMirrorRelay.rehomeSession(sessionId, targetProjectId)` that drops watchers (and their snapshot requests) the new boundary does not admit; call it from `AppWindowService.rehomeSession` whether or not the session has windows. Verify: composition test (`A moved window leaves the old project's boundary`) shows a project A bound watcher receives no mirror data after the move and cannot list the window, an unbound watcher still receives it, and a project B bound client lists it.
- [x] 2.3 Call `appWindows.rehomeSession` from the composition's `rehomeTerminalSession` follower list. Verify: the reproduction test (1.1) passes, including model context.
- [x] 2.4 Restart after a move. Verify: a test with a store directory shows the record on disk names project B after the move, and a new service restoring from it with the terminal running in project B restores the window under project B.

- [x] 2.5 Code review fixes: a per-window project scope aborts running view requests and approvals on a move; a finish racing the move types nothing and leaves a newer upload alone; the mirror forgets snapshot requests on a move and `publish` checks the client boundary; the composition revokes the terminal's approvals and grants. Verify: tests for each in `app-windows.test.mjs`, `app-window-attachments.test.mjs` and `app-window-rehome.test.mjs`.

## 3. Specs and checks

- [x] 3.1 Sync the delta into `openspec/specs/terminal-app-windows/spec.md` and mark the tests `// @covers terminal-app-windows: <Requirement title>`. Verify: `node scripts/spec-coverage.mjs` passes.
- [x] 3.2 Build workspace dependencies (`npx turbo run build --filter=@terminay/server-core...`), then run typecheck, lint, and the server-core suite with `node --test --test-force-exit --test-timeout=120000`. Verify: all pass.
- [x] 3.3 Run `openspec validate app-windows-follow-terminal-moves` and `openspec validate --specs`. Verify: both pass with no warning for this change; failures from other in-flight changes under `openspec validate --all` are noted, not fixed here.
