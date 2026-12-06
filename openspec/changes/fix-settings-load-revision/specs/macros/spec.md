## ADDED Requirements

### Requirement: Macro library keeps the newest revision

The Macros window SHALL treat the macro library as server-owned revisioned
state. When a change event arrives before the initial library read resolves, the
read's older revision SHALL NOT replace the newer state. A library whose
revision is older than the newest revision already seen SHALL be ignored, and a
different server SHALL start a fresh revision series.

#### Scenario: Change arrives before the initial read resolves

- **WHEN** the selected server publishes a macro change at a newer revision
  while the window's initial library read is still in flight
- **THEN** the window keeps the newer change and ignores the read's older
  revision

#### Scenario: A server that reports no revision

- **WHEN** a macro library arrives with no revision
- **THEN** it is applied unchanged
