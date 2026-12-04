## ADDED Requirements

### Requirement: A local server's arguments reach it as literal text

The Terminay Server SHALL start a local connected server with the command and arguments saved in its entry, passing each argument so that a command shell treats it as literal text. On Windows, a batch-file command such as `npx.cmd` runs through `cmd.exe`, so the server SHALL spawn it through `cross-spawn` 7.1.0 or later, whose batch-file argument escaping has no known command- or argument-injection advisory. The dependency lockfile SHALL resolve every `cross-spawn` at 7.1.0 or later.

#### Scenario: Shell metacharacters in a batch-file argument

- **WHEN** a Windows user adds a local entry whose command is a batch file and whose argument contains `&`, `|`, or a double quote preceded by backslashes
- **THEN** the server starts only that batch file and no other command runs

#### Scenario: Lockfile resolves an unpatched spawn library

- **WHEN** the dependency lockfile resolves any `cross-spawn` below 7.1.0
- **THEN** the release-evidence check fails
