## 1. Reproduce

- [x] 1.1 Add a service test with the native fixture: a chat execution whose agent ends without `chat_post` gets one follow-up. Verify: run on unchanged code, it fails (no follow-up is sent); record the command and output.

## 2. Briefing

- [x] 2.1 Replace the "provider output is diagnostic" line in `runtime.ts` with the plain line about chat, keeping "Bot posts do not trigger executions." Verify: `bot-runtime.test.mjs` asserts the new wording and that the old one is gone.

## 3. Follow-up

- [x] 3.1 `messages.ts`: report whether an execution has any bot message, deleted ones included, action entries excluded. Verify: `bot-messages.test.mjs` covers a post, a deleted post, an action entry only, and another execution's post.
- [x] 3.2 `native.ts`: let the owner offer a follow-up; at a natural turn end with nothing wrong, send it once instead of closing the input (Claude Code only), charge its `init` to an unstarted follow-up counter, emit its text, let an error in the follow-up turn itself not fail the execution, and end normally after the next turn. Verify: `bot-done-check.test.mjs` covers sent once, not offered or not wanted, a throwing check, pending background work, after an accepted done answer (none), after a "waiting" answer then a natural end (sent), a failed turn (none), a failed follow-up turn (completes), a notification arriving before the follow-up's `init`, background work started in the follow-up turn, a cancel during the follow-up turn, and a Codex client (none).
- [x] 3.3 `service.ts`: offer it to chat executions only, checking at turn end for a post by the execution; append the text to the transcript. Verify: service tests cover silent chat → one follow-up in the transcript and completed; reply in the follow-up → one post; posted chat → none; trigger origin → none.

## 4. Spec and checks

- [x] 4.1 Update the delta spec and ADR-0163, with its README index row. Verify: `openspec validate --all` passes for this change.
- [x] 4.2 Build, typecheck, lint and run server-core tests (bounded `node --test`). Verify: all exit 0.
