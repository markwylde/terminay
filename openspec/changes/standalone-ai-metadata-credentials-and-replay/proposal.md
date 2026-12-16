## Why

On a standalone Terminay Server started with `--ai-providers codex` (or
`claude-code`), **Set tab title with AI** and **Set tab note with AI** always
fail with "AI request is invalid." and the provider CLI is never started
(issue #1054). Desktop's embedded server works, so the same request gives
different results depending on which server a client is connected to.

Two wiring faults cause it. `AiService` hands its whole options object to
`AiMetadataService`, so metadata generation inherits the dictation credential
resolver, whose provider lookup throws `invalid_request` for anything but
`openai` and `openai-compatible`. And the standalone CLI gives the service a
fresh `TerminalReplayRegistry` that nothing ever appends to, so even with the
credential fault fixed every prompt would carry "(no terminal output
captured)" instead of the terminal's recent output.

## What Changes

- `AiService` gives metadata generation and dictation separate credential
  resolvers (`metadataCredentialResolver`, `dictationCredentialResolver`) and
  builds each focused service's options explicitly. Metadata generation and
  model discovery never see the dictation resolver; a host that has none for
  metadata leaves the CLI provider to its own sign-in. **BREAKING** (internal
  API only): `AiServiceOptions.credentialResolver` is replaced by the two
  named options; every caller is in this repository.
- `@terminay/server-core` gains a replay source backed by the terminal
  service's retained output (its bounded replay ring), the server-side
  equivalent of the Desktop authority's output-tail replay.
- The standalone server wires metadata generation to that replay source and
  passes no credential resolver for metadata.
- A standalone integration test starts the server with a fake Codex CLI and
  asserts that a title is generated and the provider prompt carries the
  terminal's output.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-tab-metadata`: "Identical generation behaviour on every server" gains
  scenarios stating that a standalone server runs an enabled CLI provider
  (generation and model discovery) with the provider's own sign-in and builds
  its context from only the target terminal's server-owned output. The
  standalone test also covers the existing "AI provider execution happens on
  the server machine" requirement, which leaves the coverage-gap list.

## Impact

- `packages/server-core/src/aiService/index.ts` (`AiService` options).
- `packages/server-core/src/aiService/replay.ts` (terminal-service replay source).
- `apps/terminay-server/src/cli.ts` (standalone AI wiring).
- `electron/serverTerminalAuthority.ts` (dictation resolver option renamed).
- `openspec/coverage-gaps.json` loses the two now-covered ai-tab-metadata
  requirements.
- No protocol, client, or settings change.
