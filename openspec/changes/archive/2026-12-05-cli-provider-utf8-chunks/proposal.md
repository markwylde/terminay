## Why

AI tab metadata generation can corrupt a provider's reply: when a Codex or
Claude Code CLI writes a multibyte UTF-8 character so that its bytes arrive in
two reads, the server decodes each read on its own and the character becomes
U+FFFD replacement characters. A title or note generated from a CJK or
emoji-heavy reply then contains `�` where a character should be (#763).

## What Changes

- Terminay Server decodes each provider CLI stream as one UTF-8 stream across
  chunk boundaries, so a multibyte character split between two reads is
  preserved.
- The output cap and credential redaction are unchanged in intent; the cap now
  counts the decoded bytes exactly.
- A unit test reproduces the split-chunk corruption and passes after the fix.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `ai-tab-metadata`: adds a requirement that provider output is decoded as one
  UTF-8 stream across chunk boundaries.

## Impact

- `packages/server-core/src/aiService/cliProvider.ts` (`runCli`).
- `packages/server-core/test/provider-cli.test.mjs`, run by the
  `@terminay/server-core` test script and the workspace test graph.
- No protocol, settings, or UI change.
