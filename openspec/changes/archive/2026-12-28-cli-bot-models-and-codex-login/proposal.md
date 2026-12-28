## Why

A bot's Model menu misses choices its CLI supports. Someone who has signed a Codex bot in with ChatGPT also has to repeat the browser flow for each new bot.

## What Changes

- Ask the installed Codex and Claude Code CLIs for model choices. Update both pinned image packages and use the same source when validating choices and selecting a background model.
- Offer a confirmed one-time copy of a ChatGPT sign-in from another Codex bot on this server. Keep the existing sign-in flow and every other credential method.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `builtin-agents-extension` gets Codex and Claude Code models from their CLIs.
- `extension-platform` lets a native bot agent delegate model discovery to its driver.
- `bot-environment` permits an explicit copy of the built-in Codex login between two bots.

## Impact

The bot extension, extension API, server, client and Agent tab change together. Image updates bring new CLI pins. A local helper handles the login without exposing it to the server or client.
