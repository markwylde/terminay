## Why

A bot's Configure › Profile is one long page that mixes who the bot is with how its agent runs and signs in. Its Sign-in part shows every credential at once: a Claude Code bot that signs in with an API key still shows the Sign in with Claude card and the whole Sign-in token form, each with its own Save and Copy controls. On a desktop the page is tall and hard to scan, and it is not clear which of the three credentials is the one in use (issue #806).

## What Changes

- Configure gains an **Agent** tab, after Profile. It holds what decides how the bot's agent runs: the agent, its model, the approval mode, the sign-in, and the access it has beyond its container (Terminay MCP access, Inspect other bots).
- Profile keeps who the bot is and how it behaves: Identity (name, avatar, description, instructions), Behaviour (Investigate failures, Remember rules), and Delete. Its Summary card, which only repeated the header and the tab counts, goes.
- Sign-in becomes one card. Its choice lists every way the agent can sign in, and only the chosen way's controls are shown under it: the device sign-in's Sign in / Sign out, or that one token's value, Save and copy. Choosing a way that is ready (a saved token, or a device login on this bot) makes it the bot's sign-in at once; a way that is not ready yet becomes the sign-in when its value is saved or its device sign-in completes.
- Copy from another bot becomes one menu button beside Save, instead of a separate choice and Copy button.
- Settings on the Agent tab save as they change, as the sign-in choice already did; Profile keeps its Save.
- A new bot opens on Configure › Agent, where it is asked to sign in. Chat's sign-in link opens the Agent tab. Refusals for a bot that is not signed in name **Configure › Agent › Sign-in**.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: Configure's tabs gain Agent; which settings live on Profile and which on Agent; the Agent tab saves as it changes; a new bot opens on Agent; approval-mode text for an Autonomous-only agent is on the Agent tab.
- `bot-environment`: the Sign-in setting lives on the Agent tab and shows only the chosen way's controls; refusals name Configure › Agent › Sign-in; tokens are entered on the Agent tab.
- `claude-bot-sign-in`: Sign in with Claude is offered in Configure › Agent › Sign-in.

## Impact

- Renderer: `src/workspace/bots/BotTab.tsx`, `BotProfilePanel.tsx`, `BotSignInSection.tsx`, a new `BotAgentPanel.tsx`, `BotChat.tsx`, `BotsSection.tsx`, `botTabHost.ts`, `botPanels.css`.
- Server: refusal wording in `packages/server-core/src/botService/service.ts` and `composition.ts`, and their tests.
- E2E: `e2e/bots.spec.ts` helpers and the tests that change agent, access or sign-in settings.
- No protocol, storage or security-boundary change: the same `bots.save` and credential commands are used, with the same partial drafts.
