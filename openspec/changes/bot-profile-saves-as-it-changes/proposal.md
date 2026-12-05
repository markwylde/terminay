## Why

A bot's Profile tab is the one settings screen that still waits for a Save button. Switch Investigate failures or Remember rules, or edit the name, and nothing is saved until the user scrolls to a Changes card and presses Save; leave the tab first and the edit is lost. Every other settings screen, including the same bot's Agent tab and its CPU, Memory and Processes limits, saves as it changes (design-system rule 33). The terminay-bots spec asks for the Save, so the product contract itself contradicts rule 33 (issue #891).

## What Changes

- Investigate failures and Remember rules save as soon as they are switched.
- The Avatar style and Colour choices save as soon as they are chosen.
- Name, Character (the avatar) and Description save when their field is left, or a second after the last key, as the bot's limits do. Instructions save when the field is left: rule 33 says prompts apply only on leaving the field, so a half-typed instruction never reaches a session that starts mid-edit. (The issue listed Instructions with the one-second fields; rule 33 governs.)
- Leaving Profile saves any text still waiting for its second.
- Profile says, without a Save, that its settings apply to sessions that start after they are saved.
- A failed save follows rule 33: a switch or choice returns to its saved value, with a message at it that starts with that value and says why. Typed text is kept, marked not saved, with Try again. A wrong value (an empty name, a name over 40 characters, more than one avatar character, an over-long description or instructions) saves nothing and says why on its field.
- **BREAKING (UI)**: The Changes card, with Save, Revert, "Unsaved changes" and "No unsaved changes", is removed from Profile.
- Each Profile save sends only the setting that changed (with the bot's saved name and agent, which every save names), so it never undoes a save from the Agent tab or a concurrent edit of another setting. The name and agent each save carries are the newest this window knows; a rename or agent change made elsewhere in the same instant is the one remaining overlap (see design). Profile and Agent saves of one bot go to the server one at a time.
- The E2E and component tests that press Profile's Save are updated to the new behaviour.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `terminay-bots`: *Profile and Agent tabs divide a bot's settings* — Profile holds no Save. Two requirements are added: *A bot's settings save as they change* and *A bot setting that fails to save keeps the user's work*, covering both tabs.

## Impact

- `src/workspace/bots/BotProfilePanel.tsx`: per-setting saves, field errors and Try again; Changes card removed.
- `src/workspace/bots/BotAgentPanel.tsx`: its save queue and newest-saved profile move to a module both tabs share.
- `scripts/bots-ui.test.mjs` and `e2e/bots.spec.ts`: tests that pressed Profile's Save, and the #885 corner test that measured it.
- No protocol or server change: `bots.save` already merges a partial draft over the stored bot.

## Coordination

`bot-mentions-hand-over` (#890) also modifies *Profile and Agent tabs divide a bot's settings*, renaming Inspect other bots to Other bots. This delta carries that rename. If `bot-mentions-hand-over` is archived after this change, its block for this requirement must first take this change's text, or it would bring Profile's Save back into the main spec.
