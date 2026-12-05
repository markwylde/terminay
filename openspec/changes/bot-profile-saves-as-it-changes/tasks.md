## 1. Reproduce

- [x] 1.1 Add bots-ui component tests that switch Remember rules and edit the name, description and instructions on Profile without pressing Save, refuse a switch and typed text, and expect each to save on its own with no Save; run them on unchanged code and record that they fail. Verified by the recorded failing output.

## 2. Shared save queue

- [x] 2.1 Create `src/workspace/bots/botSettingsSave.ts` with a per-bot save queue and the moved `lastSaved`/`newestSaved`; `BotAgentPanel` uses it. Verified by the existing Agent tab bots-ui tests passing, and a new test where Agent and Profile save in quick succession and both settings land.

## 3. Profile saves as it changes

- [x] 3.1 Investigate failures, Remember rules, Avatar style and Colour save on change, show the pending value, and on refusal show the saved value with `Still <value>. <reason>`. Verified by bots-ui tests for a saved switch, a refused switch and a refused colour.
- [x] 3.2 Name, Character and Description save on blur or after one second without typing; Instructions on blur only; refused text stays with `Not saved` and Try again; invalid text saves nothing and shows why at its field. Verified by bots-ui tests for debounce, instructions-on-blur, refusal + Try again, an empty name and an over-long description.
- [x] 3.3 A text save still waiting when Profile unmounts is sent. Verified by a bots-ui test that types a description and switches tab within a second.
- [x] 3.4 Remove the Changes card (Save, Revert, status), its styles, and the kitchen sink's copy of it; add the applies-from-now note. Verified by a bots-ui test that Profile has no Save button and shows the note.
- [x] 3.5 Each Profile save sends only its setting plus `id`, `name` and `agentId`. Verified by the updated bots-ui test "the Agent tab saves only its own setting, and Profile saves no agent setting".

## 4. Tests and docs

- [x] 4.1 Update tests that pressed Profile's Save: bots-ui (Remember rules saves off, keeps Remember rules, avatar style, Agent/Profile together) and `e2e/bots.spec.ts` (`withoutRememberRules`, Investigate failures off, no maximum turn setting); rewrite the #885 corner test to measure the Remember rules switch and Delete. Verified by `npm run test:bots-ui` and the bots spec through `npm run test:e2e` passing.
- [ ] 4.2 Capture Profile screenshots (saved, refused switch, refused text). Verified by the images attached to the pull request.
- [x] 4.3 `openspec validate bot-profile-saves-as-it-changes` passes, and `openspec validate --all` reports no failure this change adds. Verified by their output.
