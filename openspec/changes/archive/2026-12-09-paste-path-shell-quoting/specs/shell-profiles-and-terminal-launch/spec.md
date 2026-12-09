## MODIFIED Requirements

### Requirement: Session metadata retention and environment redaction

The resolved profile identity, target summary, path quoting, working directory, and creation
time SHALL be retained as terminal-session metadata. Environment values MUST NOT
be retained in workspace snapshots, events, recordings, diagnostics, or error
reports.

#### Scenario: Session records what was resolved

- **WHEN** a profile or default changes after a session was created
- **THEN** that session's metadata still records the profile identity, target
  summary, path quoting, working directory, and creation time resolved at its creation

#### Scenario: Environment values are absent from diagnostics

- **WHEN** a diagnostic, recording, event, or error report is produced
- **THEN** it contains no launch environment values
