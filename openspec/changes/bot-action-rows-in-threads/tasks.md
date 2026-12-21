Server tests run after `npx turbo run build --filter=@terminay/server-core...`, in `packages/server-core`, as `node --test --test-force-exit --test-timeout=120000 test/<file>`.

## 1. Reproduce

- [x] 1.1 Add `test/bot-action-threads.test.mjs`, which records an action through `BotService.recordAction` for an execution answering a top-level message, one answering a reply and a trigger run with a thread. Verified: on unchanged code it fails those three with `actual: undefined` for `threadId`, and passes the no-thread control.
- [x] 1.2 Move the Terminay actions E2E in `e2e/bots.spec.ts` to expect the rows in the message's thread, and capture the main chat and the thread before the change. Verified: on unchanged code it fails with the rows in the main stream, and both screenshots exist.

## 2. Message log

- [x] 2.1 Add `actions` to `BotThreadSummary` and `threadId` to the trigger draft and trigger origins in `packages/protocol`. Verified: `npx turbo run build --filter=@terminay/server-core...` exits 0.
- [x] 2.2 Record actions with `replyThreadId` in `recordAction` and `postGuestMessage`, falling back to top-level. Verified by `bot-action-threads.test.mjs`, tagged `Actions are recorded in the execution's thread`: the 1.1 cases, a root deleted during the call, a trigger deleting itself, a guest post, a Remembered entry, and deleting the root.
- [x] 2.3 Fold within the same thread, emit `message.thread` for the root (also when the cap drops its actions), and derive `actions` in the summary. Verified by cases in the same file for interleaved folds, a fold's time and sequence, events, a mixed thread, an action-only thread and the cap.
- [x] 2.4 Leave actions out of the briefing's and a mention's thread excerpts and counts, and an action-only summary out of inspection. Verified by cases in `bot-action-threads.test.mjs`.

## 3. Triggers

- [x] 3.1 Add `threadId` to the stored trigger, its substance, firing and origin, validated in `prepare` and `save`. Verified by cases in `bot-triggers.test.mjs` tagged `bot-triggers: A trigger can name a thread`: create, get, list, reply normalisation, refusals, removal, a repeat of a deleted root, revision, enable, an edit after a firing occurred, Run now, inspection, and restart.
- [x] 3.2 Describe it in `triggers_create` and `triggers_update`, the briefing's trigger and Where to post lines, and the check-in and failure prompts. Verified by cases in `bot-runtime.test.mjs` tagged `bot-message-log: A trigger's runs post in its thread` and with the modified requirements.
- [x] 3.3 Post a blocker's message in the trigger's thread, falling back to top-level. Verified by cases in `bot-triggers.test.mjs` tagged `bot-execution-resilience: Needing a human is reported once per block`, one across a restart.
- [x] 3.4 Fire a 5-minute trigger with a thread and record a `write_terminal` action from each run. Verified by a case in `bot-triggers.test.mjs` asserting every row is in the thread and none top-level.

## 4. Chat

- [x] 4.1 Show actions in the reply bar, mark new ones without pinning, honour hidden tool calls, and let actions advance only the device's read position. Verified by `threadModel.test.ts` (`npm run test:workspace-models`) and `scripts/bots-ui.test.mjs` cases tagged `Reply bar shows a thread's actions`.
- [x] 4.2 Apply `action.recorded` in the open thread panel and count actions in its divider. Verified by a `bots-ui.test.mjs` case tagged `Thread panel shows a thread's actions`.
- [x] 4.3 Keep a trigger's `threadId` through the editor form. Verified by a `triggersModel.test.ts` case.

## 5. End to end and sync

- [ ] 5.1 Pass the 1.2 E2E, and give the narrow and wide Chat E2E a top-level action group. Verified: `npm run test:e2e -- e2e/bots.spec.ts --grep "Terminay actions|narrow Chat puts"` passes, with after screenshots of the main chat and the thread.
- [x] 5.2 Sync the deltas into `openspec/specs/`. Verified: `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.
- [ ] 5.3 Run lint, typecheck, `npm run test:workspace-models`, the server-core bot tests and the bots-ui tests. Verified: all exit 0.
