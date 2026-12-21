## 1. Reproduce

- [x] 1.1 Add `packages/server-core/test/bot-action-threads.test.mjs`, which records an action through `BotService.recordAction` for an execution answering a top-level message, one answering a reply and a trigger run with a thread. Verified: on unchanged code `node --test --test-force-exit --test-timeout=120000 test/bot-action-threads.test.mjs` fails those three with `actual: undefined` for `threadId`, and passes the no-thread control.

## 2. Message log

- [ ] 2.1 Record actions with `replyThreadId` in `recordAction` and `postGuestMessage`, falling back to top-level. Verified by the 1.1 test and cases for a root deleted during the call and a guest post, tagged with the requirement.
- [ ] 2.2 Fold within the same thread, emit `message.thread` for the root, and derive `actions` in the thread summary. Verified by cases in the same file for interleaved folds, events, counts, and an action-only thread.
- [ ] 2.3 Leave actions out of the briefing's and a mention's thread excerpts. Verified by a briefing case whose thread's newest four entries are actions.

## 3. Triggers

- [ ] 3.1 Add `threadId` to the trigger draft, stored trigger, substance, firing and origin, with validation in `save`. Verified by cases in `bot-triggers.test.mjs` for create, get, reply normalisation, refusals, removal, a repeat of a deleted root, revision, and stored state surviving a restart.
- [ ] 3.2 Describe it in `triggers_create` and `triggers_update`, the briefing's trigger and Where to post lines, `chat_post`, and the check-in and failure prompts. Verified by briefing and tool-description cases.
- [ ] 3.3 Post a blocker's message in the trigger's thread, falling back to top-level. Verified by cases for both, tagged `bot-execution-resilience`.
- [ ] 3.4 Fire a 5-minute trigger with a thread and record a `write_terminal` action from each run. Verified by a case asserting every row is in the thread and none top-level.

## 4. Chat

- [ ] 4.1 Show actions in the reply bar, mark new ones without pinning, honour hidden tool calls, and count actions in the thread divider. Verified by `threadModel.test.ts` and `scripts/bots-ui.test.mjs` cases.
- [ ] 4.2 Apply `action.recorded` events in the open thread panel. Verified by a `bots-ui` case where a row appears without reloading.
- [ ] 4.3 Keep a trigger's `threadId` through the editor form. Verified by a `triggersModel.test.ts` case.

## 5. End to end and sync

- [ ] 5.1 Update the Terminay actions E2E in `e2e/bots.spec.ts` to find the rows in the message's thread and not top-level, with screenshots of both. Verified: `npm run test:e2e -- e2e/bots.spec.ts --grep "Terminay actions"` passes.
- [ ] 5.2 Capture the same views before the change for the pull request. Verified: both screenshots exist.
- [ ] 5.3 Sync the deltas into `openspec/specs/`. Verified: `openspec validate --all` and `node scripts/spec-coverage.mjs` exit 0.
- [ ] 5.4 Run lint, typecheck, workspace model, server-core bot and bots-ui tests. Verified: all exit 0.
