## 1. Reproduce

- [x] 1.1 Add `bot-runtime.test.mjs` tests for the briefing's reply line (top-level user message names its ID as `threadId`; thread reply names the root; non-chat trigger allows top-level for unprompted news), `replyThreadId` on `sessions_get` and `otherExecutions`, and the `chat_post` description. Verify: run on unchanged code with bounded `node --test`, they fail; record the command and output.

## 2. Briefing and tool text (`runtime.ts`)

- [x] 2.1 Replace the fixed "Otherwise post top-level…" sentence with a "Where to post:" line chosen from the trigger message or watched execution, ending with the "if unsure" rule. Verify: 1.1 briefing tests pass; a check-in test asserts the watched thread ID; the old sentence is gone.
- [x] 2.2 Trigger paragraph: a follow-up trigger names the request's thread ID in its prompt. Verify: a briefing assertion.
- [x] 2.3 `chat_post` description agrees with the briefing. Verify: 1.1 description test passes.
- [x] 2.4 `summary()` and `recentFailures` carry `replyThreadId` (reply → root, top-level → own ID, none/deleted → null). Verify: tests cover top-level, reply, trigger and deleted message.
- [x] 2.5 Trigger-less `needs-human` posts in the request's thread (own `replyThreadId`, or a check-in/failure run's related one), top-level if that thread is gone. Verify: `bot-outcome-report.test.mjs` covers chat, check-in, deleted-thread fallback and no-request cases.

## 3. Follow-up prompts

- [x] 3.1 `checkIns.ts`: the prompt says to post about a request's work in its `replyThreadId`. Verify: `bot-check-ins.test.mjs` asserts it.
- [x] 3.2 `failureFollowUps.ts`: the same for failure investigation. Verify: `bot-failure-follow-ups.test.mjs` asserts it.
- [x] 3.3 `native.ts`: the silent-chat follow-up says to reply in the message's thread, keeping its `Just checking:` opening. Verify: `bot-chat-follow-up.test.mjs` and `bot-done-check.test.mjs` pass and assert the wording.

## 4. Spec and checks

- [x] 4.1 `openspec validate --all` passes. Verify: exit 0.
- [x] 4.2 Build, typecheck, lint and run server-core tests (bounded `node --test`). Verify: all exit 0.
