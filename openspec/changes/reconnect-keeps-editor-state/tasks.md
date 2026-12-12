## 1. Reproduce

- [x] 1.1 Add `scripts/reconnect-keeps-state-harness.tsx` and `scripts/reconnect-keeps-state.test.mjs`: real `useServerAutomations`/`useServerBots` over a swappable fake connection, mounting `AutomationEditorPanel` and `AutomationRunPanel`. Verified: on unchanged code the editor-draft, link-drop, Run tab and bot tests fail for the reasons in issue #1063.

## 2. Carry projections across a connection change

- [x] 2.1 Add `src/workspace/useServerProjections.ts`: the shared loop that remembers each server's last published state, passes it to a restarted controller, keeps it (marked `loading`) while an attached entry has no connection, and drops it when the entry leaves or stops serving the capability. Verified by the reconnect and link-drop tests passing.
- [x] 2.2 `useServerAutomations`: seed a restarted controller from the previous state; add `runsLoaded`, set after a runs read answers. Verified by the editor tests and `npx tsc --noEmit -p tsconfig.json`.
- [x] 2.3 `useServerBots`: seed a restarted controller from the previous state; take the confirmed order from it only when no reorder was in flight; drop per-bot maps for bots a full list no longer names. Verified by the bot tests in `scripts/reconnect-keeps-state.test.mjs`.
- [x] 2.4 `src/App.tsx`: give the two projection hooks an entry for every connection with a known `serverId`, with client and capabilities only while connected. Verified by the E2E reconnect case and `npx tsc`.

## 3. Runs are unknown until read

- [x] 3.1 `AutomationRunPanel`: treat the tab as ready, for `useCloseWhenGone` and for showing the run, only once `runsLoaded` is true, showing "Loading this run" meanwhile. Verified by the Run tab tests, including a run removed while reconnecting.

## 4. Bot tab parts follow server and bot

- [x] 4.1 `BotChat`: on a new client for the same bot, keep messages and the open thread and re-read in place. Verified by a reconnect case in `scripts/bots-ui.test.mjs`.
- [x] 4.2 `useBotOutbox` and `BotTab`: record the server id with each message, show entries by server and bot, and send or retry through the live client. Verified by the same bots-ui case with an unsent message.
- [x] 4.3 `BotMemoriesPanel` memory editor: reset a new memory only when the bot or path changes. Verified by a bots-ui case typing a new memory across a reconnect.

- [x] 4.4 `BotThreadPanel`: keep replies and catch up from its events cursor on a new client; key chat, thread and memory editor continuity by server and bot. Verified by the bots-ui reconnect case holding the thread's re-read, which fails on the old panel.
- [x] 4.5 Missed-runs notice, Home overview and the Automations list keep a carried projection on show (`automationsOnShow`, list choice while held). Verified by the list and notice case in `scripts/reconnect-keeps-state.test.mjs`.

## 5. Wire up and check

- [x] 5.1 Add the new test to `test:scripts:browser` in `package.json`. Verified: `scripts/script-test-reachability.test.mjs` passes and the suite runs it.
- [x] 5.2 `npm run lint`, `npx tsc --noEmit -p tsconfig.json`, `npm run check:ui`, `npm run check:boundaries`, `openspec validate --all`. Verified: all pass.
- [x] 5.3 Affected suites: `npm run test:workspace-models`, `npm run test:bots-ui`, `npm run test:scripts:browser`. Verified: all pass.
- [ ] 5.4 E2E in Docker through `npm run test:e2e -- e2e/automations-ui.spec.ts e2e/automations.spec.ts e2e/bots.spec.ts`, with key-state screenshots from the new reconnect case. Verified: green run, screenshots captured.
