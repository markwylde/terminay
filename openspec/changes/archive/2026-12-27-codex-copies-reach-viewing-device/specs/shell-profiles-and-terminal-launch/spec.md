## ADDED Requirements

### Requirement: Integrated shells give a command default's command environment to its command

An integrated bash, zsh, fish or PowerShell SHALL give a default's command environment to each run of the command and SHALL leave the shell's own environment as it was afterwards. The variables SHALL reach the shell as data in the same value as the default's flags and SHALL never be run as shell code.

A variable that is already set in the shell, even to an empty value, SHALL keep that value. A first-argument exception SHALL leave out the flags only. A shell that receives a variable it cannot read SHALL define no function for that command.

#### Scenario: After the command exits

- **WHEN** a command with a command environment has run in an integrated shell
- **THEN** the shell does not have the variable

#### Scenario: The user's own value

- **WHEN** the shell already has the variable and the user runs the command
- **THEN** the command receives the user's value

#### Scenario: Exception argument

- **WHEN** the user's first argument matches an exception
- **THEN** the command runs without the flags and with the command environment

#### Scenario: Command environment without flags

- **WHEN** a default adds a command environment and no flags
- **THEN** the shell defines its function and the command receives the variables

#### Scenario: Hostile value

- **WHEN** a value holds `$(touch x)`
- **THEN** the command receives those characters and nothing is executed

## MODIFIED Requirements

### Requirement: Launching an agent in a new terminal

Terminal creation SHALL accept an optional launcher id and, with it, an optional initial prompt. The server SHALL resolve the launcher against its current list of available launchers and SHALL reject the create when the launcher is unknown or unavailable. A launched terminal SHALL be created exactly as a terminal without a launcher id would be, in the same folder, profile, and working directory, under the normal profile resolution order. Once the terminal's shell is started, the server SHALL write one line into it: the command environment of any command default that applies, limited to that one command, then the launcher's executable path, then the flags of any command default that applies, then the initial prompt as one argument when one was given, each quoted for the profile's shell, and nothing else. It SHALL name the terminal by the launcher's display name until a program sets a title.

The server SHALL reject an initial prompt for a launcher that does not declare `initialPrompt`; a prompt that is empty or only whitespace, longer than 4,000 characters, contains a control character other than a newline, or begins with `-` once leading whitespace is removed; and any prompt when the profile's shell is not a POSIX shell, fish, or PowerShell. Newlines SHALL be replaced with spaces before quoting. The prompt SHALL be passed only as a quoted argument and SHALL never be written as shell code. The launcher id and prompt SHALL NOT be stored with the terminal's metadata or restore state, and restoring the terminal SHALL NOT start the agent again.

#### Scenario: Launching Claude Code in a worktree folder

- **WHEN** a client creates a terminal in a linked folder with the Claude Code launcher id
- **THEN** a terminal starts with the default profile in that folder's worktree, `claude` runs in it with no arguments, and its tab reads `Claude Code` until Claude Code sets a title

#### Scenario: Unavailable launcher

- **WHEN** a client creates a terminal with the id of a launcher whose harness is switched off
- **THEN** the create is rejected and no terminal is created

#### Scenario: Quitting the agent

- **WHEN** a user quits the agent in a launched terminal
- **THEN** the terminal stays open at the shell prompt

#### Scenario: Launching with an initial prompt

- **WHEN** a client creates a terminal with the Claude Code launcher id and the
  prompt `Fix issue #541; see $(whoami)`
- **THEN** `claude` runs with that prompt as its one argument, and the shell
  expands nothing in it

#### Scenario: Command-default flags and a prompt

- **WHEN** a client creates a terminal in a zsh profile with the Codex launcher id, the `--no-daemon` command default applies, and the prompt is `Review #88`
- **THEN** the line typed ends with the quoted Codex path, then `'--no-daemon'`, then `'Review #88'`

#### Scenario: Prompt that looks like a flag

- **WHEN** a client sends the prompt `--dangerously-skip-permissions`
- **THEN** the create is rejected and no terminal is created

#### Scenario: Prompt in a cmd profile

- **WHEN** a client sends an initial prompt for a terminal whose profile runs `cmd.exe`
- **THEN** the create is rejected with a reason saying the shell cannot take a prompt

#### Scenario: Prompt for a launcher without support

- **WHEN** a client creates a terminal with an initial prompt and a launcher
  that does not declare `initialPrompt`
- **THEN** the create is rejected and no terminal is created

#### Scenario: Launching Codex with a command environment

- **WHEN** a client creates a terminal in a bash profile with the Codex launcher id while the Codex command default applies
- **THEN** the line written gives `HC_TERMINAL_ID` to Codex alone, and the shell does not have it after Codex exits

#### Scenario: The terminal already has the variable

- **WHEN** the terminal's launch environment already holds a variable the default names
- **THEN** the line written does not set it

#### Scenario: cmd.exe profile

- **WHEN** the profile's shell is `cmd.exe`
- **THEN** the line written sets no command environment
