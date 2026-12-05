## Context

`BotProfilePanel` keeps a whole-form draft (`ProfileForm`) and a Changes card whose Save sends every Profile field at once. `BotAgentPanel` already saves each setting as it changes: it queues saves one at a time (a per-instance `useRef` queue), builds each from the newest saved profile (a module-level `lastSaved` map), shows pending values until the server answers, and on refusal shows the saved value with `Still <value>. <reason>`. `EnvironmentSettingsCard` (limits) shows the text pattern: save on blur or after one second without typing, keep the typed draft on failure, offer Try again.

The server's `bots.save` merges a draft over the stored bot (`{...previous, ...draft}`), so a draft holding only `id`, `name`, `agentId` and one setting changes only that setting. `name` and `agentId` are required by `BotDraft`; a changed `agentId` resets `modelId`.

## Goals / Non-Goals

**Goals:** Profile follows rule 33 with no Save; each save sends one setting; saves from the two tabs never undo each other.

**Non-Goals:** No protocol, server or design-system change. No change to the Agent tab's visible behaviour. Delete keeps its own button and confirmation.

## Decisions

1. **One save queue per bot, shared by both tabs.** On an `updatedAt` tie, a save's own answer wins over the projection. A new module `src/workspace/bots/botSettingsSave.ts` holds, per bot id, a promise queue and the newest profile a save returned (`lastSaved`, `newestSaved`, moved from `BotAgentPanel`). Each save is built when it is sent, from the newer of the projection and the last returned profile, naming that profile's `name` and `agentId` unless the patch changes them. Both panels call it. *Alternative:* a queue per tab — rejected, because a Profile save racing an Agent agent change could send a stale `agentId` and reset the model.
2. **Switches and choices save on change** (Investigate failures, Remember rules, Avatar style, Colour). **Name, Character and Description save on blur or after 1 s idle; Instructions on blur only** (rule 33: prompts apply on leaving the field). Each text field keeps its own draft and a "tried" marker, so a refused value is not resent until Try again or another key. On unmount, a waiting text save is sent at once, so leaving the tab or closing Configure keeps the text. Text that is refused or wrong is kept in a module map by bot and field (`unsavedText`), and comes back, still marked not saved, when Profile opens again. A debounced save never rewrites the field while it is typed in: "Code " stays as typed until the field is left, though the server stores "Code".
3. **Pending/refusal display follows the Agent tab.** Switches and choices show the pending value until the server answers, then the saved one; a refusal shows `Still <saved value>. <reason>` at the control (`error` on `SwitchRow`/`Choice`). Text fields show `Not saved. <reason>` with the field's `retry` (Try again).
4. **Validation is per field.** `profileProblem` becomes per-field checks; an invalid value saves nothing and shows its reason as the field's error.
5. **Avatar.** Choosing *Character* saves `avatarStyle` only; the server keeps the bot's stored avatar (its initial by default). The Character field saves the trimmed text, or the name's initial when cleared. Colour saves on choice.
6. **Updates from elsewhere.** A text field with no unsaved typing (draft equals its last saved value) follows new projections; a field with unsaved typing keeps it.
7. **Applies-from-now note.** The "Saved. Applies to sessions that start from now." status goes with the Changes card; the Behaviour card carries a static note that Profile's settings apply to sessions that start after they are saved.

Boundaries: renderer-only; saves still go through the existing `bots.save` command over the client transport, inside the project/window boundary. No privileged code changes.

## Risks / Trade-offs

- [Every save carries `name` and `agentId`, as the protocol requires] → they come from the newest saved profile this window knows, so a rename or agent change from another device that has not reached this window yet could be undone by a save made in that instant. Making `name`/`agentId` optional on update is a protocol change left out of scope; the window is the projection's latency.
- [A one-second debounce publishes in-progress names] → the tab title and places list may show a partial name for a moment; this is what rule 33 asks for, and Instructions (the prompt) is exempt.
- [A partial name can briefly collide with another bot's name] → the server refuses it; the field keeps the text marked not saved, and the next key or Try again resends it.
- [More server writes] → saves are debounced and only sent when the value differs from the saved one.
