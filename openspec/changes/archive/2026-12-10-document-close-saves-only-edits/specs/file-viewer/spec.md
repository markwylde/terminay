## MODIFIED Requirements

### Requirement: Initial load failure surface

A failed initial metadata request SHALL replace the loading state with an accessible error and retry action and SHALL NOT leave an indefinite spinner. A failed initial read of the whole content a panel loads for its Text, HEX, or Document view SHALL present the same accessible error and retry action, in editable and read-only panels alike, and SHALL NOT present the file as empty. Such a read that fails after the panel's content has loaded SHALL keep the panel and its draft.

#### Scenario: Metadata request fails

- **WHEN** the initial metadata request for a file panel fails
- **THEN** the loading state is replaced with an accessible error and a retry action

#### Scenario: Content read fails in an editable panel

- **WHEN** the initial content read for an editable file panel fails
- **THEN** the panel shows an accessible error with a retry action instead of an empty file
- **AND** retrying after the file becomes readable shows its content
