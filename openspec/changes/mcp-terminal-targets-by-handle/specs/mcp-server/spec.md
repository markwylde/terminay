## MODIFIED Requirements

### Requirement: Names are not identities

Tool names for terminals SHALL be conveniences and not identities. A tool SHALL resolve a terminal reference only as an opaque handle, so no name SHALL select a terminal or make a handle ambiguous. Tool results SHALL never expose capability tokens, filesystem secrets, other projects, or other server connections.

#### Scenario: Ambiguous terminal name

- **WHEN** a supplied terminal name matches more than one terminal
- **THEN** the call fails with `terminal_not_found` and no terminal is chosen

#### Scenario: A name is given as the terminal

- **WHEN** a caller supplies a terminal's display name where a handle is expected
- **THEN** the call fails with `terminal_not_found`, no terminal is chosen, nothing is written, and no approval is asked

#### Scenario: A terminal is named after another's handle

- **WHEN** one terminal's display name is another terminal's handle and a caller supplies that handle
- **THEN** the tool acts on the terminal the handle belongs to
