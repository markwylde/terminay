## 1. Reproduce and review

- [x] 1.1 Add the held-initial-commit regression against unchanged executor code and record the bounded command and failure showing two live sessions in reproduction.md.
- [x] 1.2 Reconcile proposal review findings and verify the complete planning set with openspec validate --all.

## 2. Admission and recovery

- [x] 2.1 Track each reserved slot by automation and include pending slots in isRunning; document the active-only runningCount and the supplied-controller pending-start contract, rebuild server-core and verify the exact reproduction command passes and records previousRunStillRunning with one spawned terminal.
- [x] 2.2 Add // @covers automations: Schedule trigger regressions for a later schedule after a real failed initial backend commit, independent same-automation manual reservations, trigger/MCP origins, and unrelated IDs. Assert no leaked reservations after shutdown; verify under bounded node --test with the exit watchdog.

## 3. Verification and delivery

- [x] 3.1 Verify executor, scheduler and trigger regressions, including global-limit bursts, shutdown and failed finishing writes, with bounded node tests and the exit watchdog; build dependencies, run npm run lint and npm run typecheck --workspace @terminay/server-core.
- [ ] 3.2 Reconcile code review findings and complete OpenSpec verification; verify node scripts/spec-coverage.mjs, bounded scripts/spec-task-links.test.mjs and scripts/spec-coverage.test.mjs, and openspec validate --all; record passing evidence in reproduction.md.
## Delivery follow-up

PR creation and CI are tracked in the issue workflow. Per the user, stop after CI is green; the bot merges. After the bot reports merged, watch main, sync/archive OpenSpec in a separate archive PR (including archived validation), and remove the worktree.
