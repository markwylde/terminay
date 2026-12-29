## MODIFIED Requirements

### Requirement: Template rendering is a data-only subset

Server execution SHALL support only field interpolation and literal equality branches in Eta tags and reject arbitrary JavaScript. Before any macro step executes, the server SHALL check the tags and branch structure of all type and wait templates, including inactive branches. This check SHALL use only template syntax. An unsupported tag or invalid branch structure SHALL cause the run to fail with `invalid_macro` before sending text or keys to the PTY.

#### Scenario: Unsupported template tag

- **WHEN** a later macro step contains an Eta tag outside the supported data-only subset
- **THEN** the run fails with `invalid_macro` before any text or keys reach the target terminal

#### Scenario: Unsupported tag in a wait duration

- **WHEN** a fixed wait or inactivity wait contains an unsupported Eta tag in its duration
- **THEN** the run fails with `invalid_macro` before any text or keys reach the target terminal

#### Scenario: Unsupported tag in a skipped branch

- **WHEN** a macro template contains an unsupported interpolation, statement, or branch condition in a branch the supplied values would skip
- **THEN** the run fails with `invalid_macro` before any text or keys reach the target terminal

#### Scenario: Invalid branch structure

- **WHEN** a macro template contains a dangling closing tag, an orphan or repeated `else`, a branch tag with trailing code, or an unterminated branch
- **THEN** the run fails with `invalid_macro` before any text or keys reach the target terminal

#### Scenario: Literal equality branch

- **WHEN** a macro step branches on a literal equality comparison of a field value
- **THEN** the branch is evaluated and the selected output is rendered

### Requirement: Just-in-time rendering of type steps

Terminay Server SHALL render each `type` step using the run's field values immediately before writing it to the target terminal. Rendered output limits SHALL be applied at that point.

#### Scenario: Multi-step macro

- **WHEN** a macro with several `type` steps executes
- **THEN** each step is rendered immediately before its own write

#### Scenario: Later rendering exceeds a limit

- **WHEN** field substitution in a later type step produces text that exceeds the per-step string limit
- **THEN** the run stops with error code `limit` at that step after writing the earlier valid steps
