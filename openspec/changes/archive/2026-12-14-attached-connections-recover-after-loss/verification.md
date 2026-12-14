# Verification — attached-connections-recover-after-loss

Date: 2026-12-14

## Scenario coverage (`scripts/desktop-window-connections.test.mjs`)

| Scenario | Tests |
| --- | --- |
| Retrying a lost attached connection opens a fresh channel | re-attaching after the lane is lost…; a retry waits for a lost lane that is still closing; a lane lost while it opens… |
| Replacing a channel closes the old one first and leaves siblings alone | re-attaching a connected profile replaces its lane…; the replaced lane is closed before its replacement starts to open |
| Reload releases the previous document's attached connections | after a committed main-frame load…; after render-process-gone…; an attach still opening when its document is released never lands; the next document opens only after the released lanes are closed; Desktop stops an aborted attached open before it posts an endpoint |
| A load inside the document keeps attached connections | only a committed main-frame load or a gone renderer releases the attached set |
| A newer attach supersedes one still opening | a newer attach supersedes one still opening…; a failed open leaves nothing attached…; detach or window close while an attach opens… |

## Results

- Reproduction on unchanged code (`timeout 300 node --test --test-force-exit --test-timeout=120000 scripts/desktop-window-connections.test.mjs`): first run 5 of 18 failed, final suite 14 of 27 failed, with the stale connection id returned and `openLane` never called again.
- With the change: 27 of 27 pass.
- `npm run lint`: no errors, and no findings in the changed files.
- `npx tsc --noEmit -p tsconfig.json`: the same 287 errors as `main` (unbuilt workspaces in this checkout), none new.
- Neighbouring source-shape suites that read `electron/main.ts`: 82 passed, 0 failed.
- `node scripts/spec-coverage.mjs`: passes.
- `openspec validate attached-connections-recover-after-loss --strict`: valid. `openspec validate --all`: the same 18 failures as `main`, all in other changes.

## Not verified here

- No E2E: the change is not visual, and the Desktop attach path has no existing Docker E2E harness for remote attached servers.
