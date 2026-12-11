## 1. Reproduce

- [x] 1.1 Add tests to `src/workspace/useWorkspaceViewController.test.ts` in which a request from a server other than the shown one is refused: `layout`, `closeTab` and `arrange`, then every op. Run them on unchanged code with `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/workspace/useWorkspaceViewController.test.ts`. Verified: they fail because the requests are served against the shown server's workspace.

## 2. Fix

- [x] 2.1 In `src/workspace/useWorkspaceViewController.ts`, make `applyViewRequest`'s `source` required. Refuse every op except `showHome` as `unavailable` when `source.serverId` is not `window.currentServerId()`, before any read or wait, and drop the per-op check in `openDesktop`. Verified: the reproduction tests and the existing `openDesktop` cross-server test pass.
- [x] 2.2 Add tests for the other cases. A window whose every member but `currentServerId` throws shows that the refusal comes before any read. `currentServerId()` undefined refuses. `presentView` from another server is refused. `showHome` from another server, and `layout`/`arrange` from the shown server, are still served. Pass a source in the existing unsourced tests. Verified: they pass.

- [x] 2.3 Carry the source check through the request: every wait, and the step after `closeTab`'s close and `openFile`'s open, refuses once the window no longer shows the server that asked. Verified: tests that switch the window's server mid-wait and mid-close are refused.

- [x] 2.4 Give `applyViewRequest` a window whose `currentServerId` reads the latest render (`withLiveServer`). Assert refusals are `WorkspaceViewRefusal`, and derive the refused ops from `WORKSPACE_VIEW_REQUEST_OPS`. Verified: tests pass.

## 3. Check

- [x] 3.1 Run `npm run lint`, `npx tsc --noEmit`, the bounded controller test run from 1.1, and `node --test --test-force-exit --test-timeout=120000 scripts/task16-app-feature-ownership.test.mjs`. Verified: lint, tsc and the controller tests pass. task16 has the same 4 failures on unchanged `origin/main` (pairing dialog, transfer hook, lifecycle hook, terminal activity); its workspace-view check passes.
- [x] 3.2 Run `openspec validate view-requests-only-from-the-shown-server --type change` and `openspec validate --specs`. Verified: both pass (`--all` also reports pre-existing failures in unrelated changes).
