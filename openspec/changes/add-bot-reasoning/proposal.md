## Why

Bot settings let people choose a model but give them no control over how much reasoning it uses. A per-bot choice lets someone use the effort levels supported by the model they picked.

## What Changes

- Add a **Reasoning** choice below **Model** in the Agent card. It offers **Default** and only the levels the selected model's native driver advertises and accepts.
- Save the choice immediately and capture it for new work executions. Changing the model resets the choice to Default.
- Use the native Codex and Claude Code launch settings. Keep structured private reasoning out of native bot output, including when a bot uses Default.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots` — Offer a per-bot setting that follows the chosen model and saves with the other Agent settings.
- `bot-message-log` — Keep private reasoning out of bot communication and execution details.
- `bot-cli-runtime` — Apply validated reasoning levels in host-owned work launches and keep private reasoning out of their diagnostics.

## Impact

Bot profile and execution snapshot persistence, the native model catalog and drivers, the bot protocol and Agent settings, and the existing bot runtime and UI tests. The proposal addresses Gitea issue #1811.
