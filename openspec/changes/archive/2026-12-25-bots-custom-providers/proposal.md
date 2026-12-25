# Custom Provider sign-in for bots

## Why

A bot can use Claude Code only with Anthropic and Codex only with OpenAI, although both
harnesses work with any compatible endpoint, such as OpenRouter (issue #1605).
A user cannot point a bot at another provider or pick one of its models.

## What Changes

- Configure › Agent › Sign-in offers **Custom Provider** for Claude Code and Codex bots: a Base URL
  (OpenRouter as the placeholder) and an API key.
- The key is kept in the server vault, bound to the Base URL it was entered for.
- Once both are saved, a searchable Model lookup lists the provider's models, read by the server.
- Sessions pass the URL and key to the harness through its supported environment and
  configuration only.

Everything else about the bot is unchanged.

## Capabilities

### Modified Capabilities

- `bot-environment`: the sign-in choice, the key, and the model lookup.
- `bot-cli-runtime`: how a Custom Provider execution is launched.
- `terminay-bots`: where the Model setting is shown.

## Impact

`packages/protocol`, `packages/client-core`, `packages/server-core/src/botService`,
`src/workspace/bots`. No extension contribution change.
