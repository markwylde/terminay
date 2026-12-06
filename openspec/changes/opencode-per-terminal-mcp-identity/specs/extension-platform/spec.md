## ADDED Requirements

### Requirement: A command default may leave its flags out before named first arguments

Since extension API 3.10, an applying terminal command default resolution that carries arguments MAY also carry `exceptFirstArguments`: one to sixty-four entries, each either a word of letters, digits, `.`, `_`, `:` and `-` starting with a letter or digit, or a long option `--name`, each bounded in length. The host SHALL treat a resolution whose exceptions break these rules, or that carries exceptions without arguments, as does not apply. The registry SHALL keep the exceptions with the default's arguments.

When the first argument the user gives the command equals an exception, or the exception is a long option and the first argument starts with that option followed by `=`, the default's arguments SHALL be left out of that run. Any other first argument, or none, SHALL receive them.

#### Scenario: Subcommand named as an exception

- **WHEN** the `opencode` default applies with `--standalone` and exceptions `upgrade` and `--server`, and the user runs `opencode upgrade`
- **THEN** opencode runs as `opencode upgrade`

#### Scenario: Long option exception with a value

- **WHEN** the same default applies and the user runs `opencode --server=http://localhost:4096`
- **THEN** opencode runs without `--standalone`

#### Scenario: Other first arguments

- **WHEN** the same default applies and the user runs `opencode`, `opencode -c`, or `opencode run "fix it"`
- **THEN** `--standalone` comes before the user's arguments

#### Scenario: Exceptions without arguments

- **WHEN** a resolution reports exceptions and environment but no arguments
- **THEN** the host treats it as does not apply
