## MODIFIED Requirements

### Requirement: Communication and coordination remain independent of CLI output

Only explicit execution-scoped chat posts SHALL create bot replies. Normalized native stdout, stderr, final answers and tools SHALL be diagnostic records, subject to the existing transcript/output storage limits and chunk-safe credential redaction. Concurrent admission, work ownership, revision-checked replacement, revocation and bounded runtime tools SHALL follow the bot message-log contract. A CLI final answer SHALL NOT implicitly post a message or start another execution. The native driver SHALL discard structured private thinking and reasoning before emitting diagnostics, including when the execution uses the default effort.

#### Scenario: CLI prints a final answer

- **WHEN** an execution emits an answer without invoking chat posting
- **THEN** the answer appears in execution diagnostics and the shared message log receives no bot reply

#### Scenario: Replaced execution posts late

- **WHEN** a replaced execution attempts a chat post or a desktop action
- **THEN** its revoked capability is refused before the action takes effect

## ADDED Requirements

### Requirement: Native work launches apply supported reasoning levels

The server SHALL accept only recognized levels from the native model catalog of the owning bot for the selected agent, model and sign-in. An explicit level in a work snapshot SHALL be applied through the native CLI's supported effort setting when the server verified it against the native model catalog at save and the native driver accepts the identifier. Default SHALL pass no effort override. Background executions that choose their own model SHALL pass no work effort override.

#### Scenario: A work execution starts with a verified effort

- **WHEN** a Codex or Claude Code work execution starts with a verified High in its snapshot
- **THEN** it applies High through its native effort setting and future profile edits do not affect it

#### Scenario: Default work execution

- **WHEN** a work execution has no verified override in its snapshot
- **THEN** the execution uses the agent's default effort

#### Scenario: Private reasoning arrives with a normal message

- **WHEN** a native work execution emits structured private reasoning and a normal agent message
- **THEN** the normal agent message remains diagnostic output and the private reasoning is discarded before storage or delivery
