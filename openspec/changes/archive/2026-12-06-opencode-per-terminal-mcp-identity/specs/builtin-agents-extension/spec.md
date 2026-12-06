## ADDED Requirements

### Requirement: OpenCode runs with a private server in Terminay terminals

The built-in agents extension SHALL declare a terminal command default for the command `opencode` that names no harness, so it applies whether or not the OpenCode harness is switched on. It SHALL apply only when opencode is found on the server account and the installed opencode's `--help` lists `--standalone` itself as an option, not only a longer option starting with it. It SHALL then report the argument `--standalone` and, as first-argument exceptions, the subcommands opencode 2.4.2 refuses it before (`upgrade`, `update`, `uninstall`, `acp`, `debug`, `mcp`, `plugin`, `service`, `pair` and `serve`) whether or not the help lists them, every other subcommand and alias the help lists except `run` and `mini`, and `--server`. A wrapped description line in the help SHALL NOT be read as a subcommand. Otherwise it SHALL report that it does not apply.

#### Scenario: Supporting opencode installed

- **WHEN** the installed opencode lists `--standalone` in its `--help` and a new integrated terminal starts
- **THEN** `opencode` typed there runs with `--standalone` before the user's arguments, so its MCP servers are its own children and inherit that terminal's control token

#### Scenario: Two opencode terminals use their own identities

- **WHEN** opencode runs in two Terminay terminals, each with its own workflow, and each agent calls `get_workflow` without naming a terminal
- **THEN** each call returns the workflow of the terminal that agent runs in

#### Scenario: Subcommands keep working

- **WHEN** the installed opencode's help lists the subcommands `upgrade, update`, `stats`, `run` and `mini`
- **THEN** the default's exceptions are the known refusing subcommands, then `stats`, then `--server`, and `opencode upgrade` and `opencode debug config` run without `--standalone`

#### Scenario: opencode without the option

- **WHEN** the installed opencode's `--help` does not list `--standalone`
- **THEN** the command default does not apply

#### Scenario: opencode not installed

- **WHEN** no opencode executable is found on the server account
- **THEN** the command default does not apply

#### Scenario: OpenCode harness switched off

- **WHEN** the OpenCode harness for agent status is switched off and the installed opencode lists `--standalone`
- **THEN** the command default still applies

### Requirement: The opencode check writes nothing of the user's

The extension SHALL locate `opencode` on the server's PATH, the login shell's PATH, then the per-user directories it searches for the other agent CLIs and `~/.opencode/bin`. It SHALL learn whether opencode has `--standalone` only by running the found executable with `--help`, bounded in time and output, with `HOME` and the XDG configuration, data, state and cache directories pointed at a temporary directory it removes afterwards. It SHALL NOT read or write opencode's configuration or files to decide. It SHALL run the check again when the executable changes size or modification time, and reuse its last result otherwise. A check that fails, times out or exceeds its output bound SHALL report that the default does not apply and SHALL NOT be remembered.

#### Scenario: Probe leaves the home directory alone

- **WHEN** the extension checks the installed opencode
- **THEN** nothing under the user's `~/.config/opencode`, `~/.local/share/opencode`, `~/.local/state/opencode` or `~/.cache/opencode` is created or changed, and the temporary directory is gone afterwards

#### Scenario: opencode found in its installer's directory

- **WHEN** opencode is only in `~/.opencode/bin`
- **THEN** the extension finds it there

#### Scenario: Probe fails

- **WHEN** `opencode --help` exits non-zero or does not finish in time
- **THEN** the default does not apply, and the next resolution runs the check again

#### Scenario: opencode updated

- **WHEN** the opencode executable is replaced with a different build
- **THEN** the next resolution runs `--help` again before reporting whether the default applies
