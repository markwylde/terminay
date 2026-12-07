## MODIFIED Requirements

### Requirement: Native bot drivers have executable compatibility evidence

Each built-in driver SHALL prove streaming, model selection, MCP/tool use, explicit posting, authentication failure, cancellation/cleanup, token non-persistence and shell exclusion in the bot image. Claude SHALL prove approval/rejection and races. Guided login/logout SHALL be verified against the pinned CLI per supported architecture. Bot tasks SHALL NOT execute a native CLI on the host.

A check SHALL treat the driver's completed turn as its evidence, not a clean process exit within a fixed budget. Once the check has observed the driver's terminal marker for the turn, it SHALL allow a bounded grace for the process to exit and SHALL accept the turn even if the process must then be killed. A check that has not observed the terminal marker within its budget SHALL fail with a message that names the timeout, not an exit-code comparison. An authentication-rejection check SHALL require an exit the process makes on its own.

#### Scenario: CLI version changes

- **WHEN** a built-in CLI pin changes
- **THEN** its executable compatibility checks pass in the bot image before that version is declared available

#### Scenario: Saved bot agent ids

- **WHEN** a saved profile names `com.terminay.builtin-agents/claude-code` or `com.terminay.builtin-agents/codex`
- **THEN** it resolves to the corresponding native bot agent without rewriting its identity

#### Scenario: Slow teardown after a completed turn

- **WHEN** a pinned CLI prints its turn's terminal marker and its proof, then does not exit within the grace period
- **THEN** the check kills the process and accepts the completed turn instead of failing on the process exit

#### Scenario: An ordinary check fails on its own

- **WHEN** a pinned CLI running an ordinary conformance check exits on its own with a non-zero status
- **THEN** the check fails

#### Scenario: Authentication rejection

- **WHEN** a check expects authentication to be rejected
- **THEN** it requires the CLI to exit non-zero on its own and fails if the process must be killed instead

#### Scenario: A turn that never completes

- **WHEN** a pinned CLI neither prints its terminal marker nor exits within the check's budget
- **THEN** the check fails with a message that names the timeout
