## Context

A window reload costs about 0.4 seconds and 0.5 to 0.9 CPU-seconds, against 1.4 seconds and 2.65 CPU-seconds for a start. A warm profile or different GPU flags save little.

## Decisions

- **Put the workspace back through the product's own command.** `workspace.command` closes projects, so terminals end and services let go as they do for a user. `applyHostCommand` would skip that.
- **Compare saved state; do not list what tests may touch.** The data directory is hashed when the app starts and after each test. Files the reset puts back are left out: the workspace, settings, macros, automations and workflow templates. A test reads the shared app's directory as its own, and keeps its scripts and output in a temporary folder.
- **Replace on any doubt.** A failed test, a changed file, an extra running terminal or a slow reset closes the app. The cost is one start, which every test paid before.
- **Undo emulation, then look.** Emulated media goes back to Playwright's own values, input sessions are detached, and a viewport is set by resizing the window. The page is then compared with a fresh one, and an app that still differs is replaced. A test clock belongs to the application and outlasts a reload, with no way to take it off, so an app whose test installed one is not reused.
- **A test's probe ends its app.** Helpers patch the main process and keep what they saw on a global, which a window reload does not clear. A new global there means the app is replaced.
- **Hold time, do not wait for it.** Schedules follow the held test clock, and Test source uses the normal stream observation window.
- **Reload the window; do not remount the page.** Remounting saves 0.4 CPU-seconds a test, a few seconds a run, but keeps whatever earlier tests left in the page's modules.
- **Bots share an app of their own.** Its fake engine stays ready, and each bot is deleted as a user deletes it. Tests of an engine that is down, missing or relaunched keep a private app.
- **A Playwright project for sharing specs.** Without it, a shard interleaves them with specs that start their own app, and the shared app would be closed each time.
- **One job for a pull request.** Eight runners held 100 minutes of jobs, so shards queued behind other work for three minutes and each paid its own setup. One job sets up once and hands the next test to whichever worker is free. Re-running a failure re-runs the suite. The test that rebuilds native modules has its own container.
- **Two workers per flake-hunt shard.** What a host carries is its busy runners times the workers of a shard, not the shard count. Three workers were tried in run 35613: a 24-CPU host reached a load of 100 and tests that share nothing timed out.

## Risks

- State held only in the main process could pass between tests. The first launch's checks, the isolation spec and `[shared app]` log lines are the guard; a spec that shows a leak is taken off the list or tagged `OWN_APP`.


## Follow-up from run 35677

The suite used 5,233 CPU seconds. The first bot tests overlapped native packaging and took up to 51 seconds even when passing. Schedule shared bot tests after the ordinary shared workspace tests. Keep the trace action log and failure screenshot, and make extra review images opt-in. Keep pixel assertions unconditional. Use the standalone server for journeys that exercise browser behaviour without depending on Electron. Keep harness setup out of the shipped application.

## First full measurement

Run 35681 rebuilt the dependency base and used 80m52s of CI job time across the workflow, against 61m23s in run 35677 with a warm base. The E2E container saw 12 CPUs compared with 24. It used 4,453 CPU seconds compared with 5,233, but Playwright took 10.2 minutes compared with 8.9. The native packaging container ran alongside it. The artifact upload contained 72 files compared with 1,242. All 25 checks that ran outside E2E passed, and Critical path was skipped.

The bot rail case passed in 4.4 seconds. The three failures informed the next checks. Runtime skips must not probe Settings as a workspace. A held press must start after both the guest reply and the host closing turn have arrived. A restart test must let the second launch reach the application before asking it to quit cleanly.
