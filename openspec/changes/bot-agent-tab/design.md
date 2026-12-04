## Context

Configure › Profile (`BotProfilePanel.tsx`) renders, top to bottom: Identity, Agent (agent, model, approval), Behaviour (four switches), a Changes card with Save, `BotSignInSection` (a Sign-in choice, then a card for the device sign-in and one card for every declared token, each with its own value field, Save and copy choice), a Summary that repeats the header, and Delete. A Claude Code bot therefore shows four sign-in cards whatever it signs in with. Everything is renderer-only: saves go through `server.client.save` with a partial `BotDraft`, and credentials through `BotCredentialClient`.

## Goals / Non-Goals

**Goals:**
- A Profile that is only about the bot's identity and behaviour, and an Agent tab for everything that decides how its agent runs.
- A Sign-in card that shows the controls of one way at a time.
- Fewer rows and controls on a desktop, using only shared design-system parts.

**Non-Goals:**
- Changing Profile's explicit Save to save-as-you-type text fields.
- Any change to credential storage, the protocol or the server's sign-in rules.

## Decisions

1. **Agent tab owns agent, model, approval, sign-in and access.** Terminay MCP access and Inspect other bots are permissions of the agent's sessions, so they sit with approval in an Access card on the Agent tab. Investigate failures and Remember rules describe what the bot does with its own sessions and stay on Profile as Behaviour. Alternative considered: moving only agent/model/sign-in and leaving all four switches on Profile; rejected because the issue asks for the agent stuff to leave Profile and the access switches are the most security-relevant agent settings.

2. **The Agent tab saves as it changes; Profile keeps its Save.** The sign-in choice already saved on change; making agent, model, approval and the access switches do the same (design rule 33) removes a second Save/Revert bar. Each change sends a partial draft (`{ id, name, agentId, <field> }`) with the latest saved `name` and `agentId`, the same shape `saveSignIn` already uses; the store merges it over the saved bot. While a save is in flight the control shows the pending value; on refusal it falls back to the saved value and the control's own `error` says it did not change and why (rules 33 and 43). Changing the agent also sends `modelId: null`, as the form did. The tab's saves go one at a time, each built when it is sent from the newest saved bot, so a change made while an agent change is still saving names the new agent, and answers cannot land out of order; a pending value clears only when no newer change of that setting waits, and a refusal stays until a later save works. Profile's Save takes the `agentId` the Agent tab saved last when that is newer than the projection. Profile's form drops the agent fields and its Save sends only name, avatar, colour, description, instructions and the two Behaviour switches, plus the saved `agentId` the draft type requires, so neither tab can undo the other. Profile keeps an explicit Save because its text fields (instructions up to 32 KiB) are edited at length; its two switches stay with that Save so one tab never mixes two ways of saving.

3. **Shown way vs. saved sign-in.** `BotSignInSection` keeps a local "shown" way, initialised from the saved sign-in and reset only when the saved sign-in's kind or variable changes, never on other profile updates, so an open sign-in terminal or a half-pasted token survives an autosave or a save from another device. The decision of what is shown and whether a choice saves lives in a pure function in `botsModel.ts`, unit-tested. Choosing a saved token saves the sign-in at once; choosing anything else only changes what is shown. A device sign-in is never chosen from the client: the server records it only when the agent's own sign-in completes in the container, so choosing it shows Sign in (or Sign in again) and the card names the way the bot still uses. Saving a token while it is the shown way selects it, extending the existing "a bot with no sign-in uses the token it was just given" rule. Device sign-in completion already sets the sign-in on the server. Because the server's device sign-out always leaves the bot Not signed in, Sign out is offered only while the device sign-in is the bot's sign-in (which is also the only time the server reports it signed in); a login left in the home after switching to a token is removed by Sign in again, then Sign out. A copy from another bot into the shown token selects it, as a save does. This keeps one card and still lets a user prepare a new credential before switching.

4. **Copy from another bot is a MenuButton.** One menu beside Save, listing the eligible bots; picking one copies. The list rule (same agent, token saved) is unchanged.

5. **Summary card removed.** Its three rows (sessions, agent, machine) are already in the header line and the tab counts.

6. **New bots open on Agent.** `BotTabTarget` gains an optional `configTab`, used by the New bot flow; Chat's sign-in link calls `onConfigure('agent')`. Server refusal text changes to name Configure › Agent › Sign-in.

No decision crosses the renderer/Electron privilege boundary or the bot credential boundary: secrets still go only from a password field to `BotCredentialClient.save`, and the server never returns them. The Access switches stay the owner's deliberate opt-in required by ADR-0100 (Terminay MCP reach) and ADR-0138 (inspecting other bots): a switch flip on the Agent tab is the same explicit act Profile's Save was, with the same copy beside each switch, and turning either off still takes effect at once.

## Risks / Trade-offs

- [Autosave of the agent picker could switch agents by a mis-click] → it applies only to sessions that start later; choosing the old agent again restores the agent but the model returns to Default, as it always did when the agent changed. What an agent change does to the sign-in is unchanged: a device-signed-in bot's agent change is refused by the server, now shown at the agent choice.
- [A user may not find a saved but unused token to delete it] → choosing that way shows its Delete; while it is shown but not used, the card names the way the bot still signs in with.
- [Deleting the token in use leaves the sign-in naming a token with no value] → unchanged from today; the card shows that token as Not set with its field, so the fix is in place.
- [Many E2E tests click Profile's Save after toggling access switches] → update them to the Agent tab and assert the saved state directly.
