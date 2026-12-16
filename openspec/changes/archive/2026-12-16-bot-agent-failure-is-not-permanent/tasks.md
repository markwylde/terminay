## 1. Reproduce

- [x] 1.1 Add tests in `packages/extension-api/test/bot-agents.test.mjs`: a status call that misses its deadline is followed by a status that answers ready; a status failure fences models and launch until status answers again, after which models are asked afresh. A models call that fails after status recovered neither fences nor stays cached. In `packages/server-core/test/bot-agent-host.test.mjs`, a deadline-aborted call through a real extension child is followed by a status that lifts the fence. Verify each fails on unchanged code.

## 2. Fix

- [x] 2.1 In `BotAgentRuntimeHost`, a failed call fences the agent and drops cached models. `status` always invokes the runtime, and a valid answer lifts the fence. `models` and `launch` stay fenced. Update the test that asserted status stayed unavailable to assert launch is fenced. Verified by `npm test` in `packages/extension-api`.
- [x] 2.2 Change the agent-check failure reason in `botService/service.ts` to "The bot agent did not answer its readiness check. The next run asks again." and its test in `bot-triggers.test.mjs`.

## 3. Spec, ADR, validation

- [x] 3.1 Record ADR-0208 and sync the delta into `openspec/specs/extension-platform/spec.md`.
- [x] 3.2 `node scripts/spec-coverage.mjs`, `openspec validate bot-agent-failure-is-not-permanent --type change`, `openspec validate --specs`, lint and typecheck pass; server-core bot tests pass.
