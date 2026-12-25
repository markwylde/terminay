# Design

## Goals and non-goals

Goal: any compatible endpoint for the two built-in harness drivers. Not a goal: translating between
APIs, per-provider presets, or provider settings shared across the server.

## Sign-in (boundary: client to server)

`BotSignIn` gains `{ kind: 'custom', baseUrl }`, offered by the host for `claude-code-cli` and
`codex-cli`, so no extension declares it. The saved address is `BotProfile.customProviderUrl`, set
only by the server; a client draft cannot change it. It is not secret, so it is kept in the bot store,
not the vault: the card reads it without resolving a secret and with the vault locked.

Saving, copying and deleting a provider are single server commands
(`bots.credentials.custom.save|copy|remove`) that change the key, the address, the sign-in and the
model, so the client never has to keep them in step. A key is deleted before its address is forgotten:
a vault that cannot delete it (locked) refuses the change and leaves both, and no key is left in the
vault with nothing pointing at it.
`bots.credentials.options` returns `custom: { baseUrl, example, api, copySources }`, with a null
`baseUrl` while none is saved. Switching to another saved way and back is an ordinary `bots.save`.

## The key (boundary: server vault, outbound network)

The key uses `BotTokenService` under `CUSTOM_PROVIDER_KEY_<uppercase hex of the URL's SHA-256>`, so an
address with no saved key has none. Alternative rejected: one key slot with the URL stored beside it,
which relies on every writer keeping them in step.

## Model lookup (boundary: server-side outbound request)

`bots.credentials.custom.models` takes only a bot id. The server reads `<url>/v1/models?limit=1000`
(Claude Code) or `<url>/models` (Codex) with `Authorization: Bearer`, and `anthropic-version` for the
former; it reads `data[].id` with an optional `name` or `display_name`, one page. `redirect: 'error'`,
one 20 s signal over request and body that also follows the client's cancellation, and at most 8 MiB
of decoded body.

A client with write scope can name loopback or LAN addresses. That gives it nothing it lacks: the same
scope opens a terminal on the server. Private addresses are wanted (local model servers).

## Model (boundary: untrusted model id)

A Custom Provider model is accepted when it matches `BOT_MODEL_ID_PATTERN` and is at most 256 bytes.
The list need not be readable to save it. The lookup is the design system's `Choice`, given a `search`
prop so a short list searches too.

## Launch (boundary: server to container)

Claude Code (checked with the pinned 2.1.312 against a local server, also with `--bare`):
`ANTHROPIC_BASE_URL`, the key in `ANTHROPIC_AUTH_TOKEN`, empty `ANTHROPIC_API_KEY` and
`CLAUDE_CODE_OAUTH_TOKEN`, and `ANTHROPIC_DEFAULT_{OPUS,SONNET,HAIKU}_MODEL`,
`ANTHROPIC_SMALL_FAST_MODEL` and `CLAUDE_CODE_SUBAGENT_MODEL` set to the model. All but the key are
pinned in `--settings`. A remember launch loads no settings file, so the environment alone applies.

Codex (checked with the pinned 0.165.0): `-c model_provider="terminay_custom"` with `name`,
`base_url`, `env_key="CUSTOM_PROVIDER_API_KEY"`, `wire_api="responses"`, `requires_openai_auth=false`,
`cli_auth_credentials_store="ephemeral"`, and `shell_environment_policy.exclude` naming
`CODEX_API_KEY`, `OPENAI_API_KEY` and `CUSTOM_PROVIDER_API_KEY` (the override replaces the array).
`TERMINAY_*` names are reserved for the runtime, so the variable has no such prefix.

## Risks

- A provider without the harness's API fails at the first session → the card says which API is needed.
- `localhost` means the server for the lookup but the container for the session → the card says so.
- Plain `http` exposes the key on the network → the user's choice of address.
- A bot's own settings may set `env.ANTHROPIC_AUTH_TOKEN` → that is the bot's configuration; the key
  cannot be pinned in argv.
