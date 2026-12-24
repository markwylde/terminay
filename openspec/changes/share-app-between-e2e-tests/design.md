## Context

A window reload costs about 0.4 seconds and 0.5 to 0.9 CPU-seconds, against 1.4 seconds and 2.65 CPU-seconds for a start. A warm profile or different GPU flags save little.

## Decisions

- **Put the workspace back through the product's own command.** `workspace.command` closes projects, so terminals end and services let go as they do for a user. `applyHostCommand` would skip that.
- **Compare saved state; do not list what tests may touch.** The data directory is hashed when the app starts and after each test. Workspace and settings files are left out because the reset puts them back and checks them itself.
- **Replace on any doubt.** A failed test, a changed file, an emulated viewport, media or input, an extra running terminal or a slow reset closes the app. The cost is one start, which every test paid before.
- **A Playwright project for sharing specs.** Without it, a shard interleaves them with specs that start their own app, and the shared app would be closed each time.
- **Two workers per shard, as before.** What a host carries is its busy runners times the workers of a shard, not the shard count. Three workers were tried in run 35613: a 24-CPU host reached a load of 100 and tests that share nothing timed out.

## Risks

- State held only in the main process could pass between tests. The first launch's checks, the isolation spec and `[shared app]` log lines are the guard; a spec that shows a leak is taken off the list or tagged `OWN_APP`.
