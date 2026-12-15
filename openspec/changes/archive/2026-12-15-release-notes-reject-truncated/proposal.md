## Why

The v6.15.0 release body was published cut off mid-sentence (`- Rec` under
Bots) because the AI release-notes generator never checks whether the model
finished its reply. A reply that stops at the token limit still contains the
required `##`/`###` headings, so it passes the structure check and is published
verbatim. A half-written release note is worse than the deterministic fallback.

## What Changes

- Reject any AI completion whose `finish_reason` is not `stop`, so a truncated
  reply is treated as a generation failure rather than a publishable body.
- Raise `max_tokens` so an ordinary release body fits without hitting the cap.
- Update the existing release-notes tests to advertise a normal `stop` finish
  and add a test that reproduces the truncated case.
- Note in the pull request that the already-published v6.15.0 GitHub release
  body still needs a manual repair; this change only fixes the generator.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `forge-release-distribution`: the generated-release-notes contract now
  requires the shared generator to accept only a completion the provider reports
  as finished (`finish_reason` of `stop`). A truncated reply is a generation
  failure, so canonical-forge preparation stops before builds and the GitHub
  workflow's existing fallback notes are used.

## Impact

- `scripts/release-notes-openrouter.mjs` (the shared OpenRouter request helper).
- `scripts/release-notes-openrouter.test.mjs` and `scripts/forge-release.test.mjs`
  (mock responses must advertise the finish reason).
- Directly affects both release paths that call the shared generator: the
  GitHub `trigger-release.yml` workflow (falls back to
  `generate-fallback-release-notes.mjs`) and the canonical-forge
  `prepare-forge-release-notes.mjs` preflight (fails before builds).
