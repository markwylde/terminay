## MODIFIED Requirements

### Requirement: New Terminal actions and splits

The normal **New Terminal** action SHALL use the resolved default. **New
Terminal with Profile…** SHALL provide a one-time choice without changing any
default. Split creation SHALL follow the same selection rules and MUST NOT
silently clone the running process configuration of the active terminal.

#### Scenario: One-time profile choice

- **WHEN** the user launches through **New terminal with profile…**
- **THEN** the chosen profile is used for that terminal only and no default
  changes

#### Scenario: Splitting a terminal

- **WHEN** the user splits a terminal that is running a non-default profile
- **THEN** the new terminal resolves through the normal selection order rather
  than cloning the active terminal's running process configuration
