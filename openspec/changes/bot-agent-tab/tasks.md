## 1. Reproduce

- [x] 1.1 Add an E2E test in `e2e/bots.spec.ts` asserting that a bot signed in with an API key shows no sign-in token field and no Sign in with Claude controls, that Profile has no agent or sign-in settings, and that an Agent tab exists; run it with `npm run test:e2e` on unchanged code and record that it fails for that reason.

## 2. Agent tab

- [x] 2.1 Add `agent` to `BOT_CONFIG_TABS` after `profile` with its label, icon and the agent/model place detail (moved from Profile); verify by typecheck and the new E2E test seeing `[data-terminay-bot-config-tab="agent"]`.
- [x] 2.2 Create `BotAgentPanel.tsx` with the Agent card (agent picker, model, approval), the Sign-in card and the Access card (Terminay MCP access, Inspect other bots), each saving only its own setting on change, with a per-control error on refusal; verify with E2E tests for model/approval/access saves.
- [x] 2.3 Remove Agent, access switches, Sign-in and Summary from `BotProfilePanel.tsx`, keeping Identity, Behaviour, Save and Delete, with Save sending only Profile's settings; verify the Profile assertions of 1.1 and an E2E test that an unsaved rename and an Agent tab model change are both kept.

## 3. Sign-in card

- [x] 3.1 Add a pure `signInChoice` model in `botsModel.ts` (what is shown, whether a choice saves, the hint) with unit tests in `botsModel.test.ts`; verify with the bounded `node --test` run.
- [x] 3.2 Rework `BotSignInSection.tsx` into one card that shows only the chosen way's controls, resets the shown way only when the saved sign-in's kind or variable changes, offers Sign out only for the device sign-in in use, and selects a token when it is saved or copied there; verify with the E2E test of 1.1 and the device sign-in tests.
- [x] 3.3 Replace the copy choice and button with a `MenuButton` beside Save or Replace; verify with typecheck and the E2E sign-in test.

## 4. Navigation and wording

- [x] 4.1 Add `configTab` to `BotTabTarget`, applied (with the narrow index closed) by `BotTab`'s focus handler; open new bots on Agent; point Chat's sign-in link at Agent; verify with E2E `createBot` landing on the Agent panel.
- [x] 4.2 Change server refusals to name Configure › Agent › Sign-in, update `scripts/bots-ui.test.mjs` and add a server-core assertion of the wording; verify with `npm run test:bots-ui` and the server-core tests.
- [x] 4.3 Change the New bot dialog's agent help to name the Agent tab; verify by reading the dialog in the E2E screenshots.

## 5. Tests and checks

- [x] 5.1 Update existing E2E tests and helpers for the new tab and autosave; verify `npm run test:e2e -- e2e/bots.spec.ts` passes.
- [x] 5.2 Run lint, typecheck, unit tests and `npm run check:ui`; verify all pass with no count rising.
- [x] 5.3 Capture before/after screenshots of Profile and the Agent tab for each Claude Code sign-in way; verify they show only the chosen way's controls and attach them to the pull request.
