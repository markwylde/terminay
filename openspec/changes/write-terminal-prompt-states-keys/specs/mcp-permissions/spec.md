## ADDED Requirements

### Requirement: Terminal write approval details

An approval prompt for writing to a terminal SHALL state, in the order they are written, its text, every named key it presses or that it presses none, and whether it submits. Its summary SHALL name the keys it presses and whether it submits, so a collapsed prompt never reads as typing alone.

#### Scenario: A terminal write that presses Enter
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` on Terminal 1 with the text `rm -rf ~/x` and the keys `Enter`
- **THEN** the prompt reads that it wants to type into Terminal 1, then press Enter, and its details show Text `rm -rf ~/x`, Keys `Enter`, and Submit `No`

#### Scenario: A terminal write with several keys that submits
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with no text, the keys `Ctrl+C` and `Ctrl+D`, and submit
- **THEN** the prompt's details show Keys `Ctrl+C, Ctrl+D`, in that order, and Submit `Yes`, and its summary names both keys and the submit

#### Scenario: A terminal write with no keys
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with the text `ls` and no keys
- **THEN** the prompt's details show Text `ls`, Keys `None`, and Submit `No`

### Requirement: Terminal write text names the keys it presses

Terminal-write text is written exactly, so a line break in it presses Enter and another control character presses its key. A prompt whose text contains a line break or another control character SHALL say so in its summary, and SHALL show each control character other than a line feed or tab as a visible symbol.

#### Scenario: Text that carries a carriage return

- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with the text `rm -rf ~/x` followed by a carriage return, and no keys
- **THEN** the prompt reads that it wants to type into the terminal with line breaks that press Enter, and its Text detail shows the carriage return as a visible symbol

### Requirement: Terminal open approval details

An approval prompt for opening a terminal SHALL state its name and working directory when given, the shell profile it starts, its split placement when it is split, and the project it opens in as the server would resolve it, including the project it defaults to.

#### Scenario: Opening a terminal names its profile and project
- **WHEN** Full Terminal Management is Ask Permission and an agent with workspace reach calls `open_terminal` named "Builds" in `/srv/app` with the shell profile "Zsh login" in the project "API"
- **THEN** the prompt's details show Name "Builds", Working directory `/srv/app`, Shell profile "Zsh login" with its id, and Project "API"

#### Scenario: Opening a terminal from a project terminal with no profile or project
- **WHEN** Full Terminal Management is Ask Permission and an agent in a terminal of the project "API" calls `open_terminal` with no shell profile and no project
- **THEN** the prompt's details show Shell profile `Default` and Project "API"

#### Scenario: Opening a terminal with workspace reach and no project
- **WHEN** Full Terminal Management is Ask Permission and a workspace-reach caller calls `open_terminal` with no project and no split, even before the automation space exists
- **THEN** the prompt's details show Project "Automations"

#### Scenario: A chat splits a terminal with no tab named

- **WHEN** Full Terminal Management is Ask Permission and a chat calls `open_terminal` split to the right, naming no tab and no project
- **THEN** the prompt's details show Split `right of the tab in front` and a Project that names the project its window shows, or the automation space when the window shows none

#### Scenario: Opening a split beside a tab in another project
- **WHEN** Full Terminal Management is Ask Permission and a workspace-reach caller calls `open_terminal` split to the right beside the tab "api server" in the project "API", naming no project
- **THEN** the prompt's details show Split `right of api server` and Project "API"

### Requirement: Malformed terminal writes and opens are refused before asking

When the policy would ask, a terminal write or open whose parameters are invalid SHALL be refused as a bad request before any approval is created, so no one is asked to allow a call that cannot run. Never Allow SHALL still refuse such a call with `permission_denied`.

#### Scenario: A malformed terminal write is refused without asking
- **WHEN** Full Terminal Management is Ask Permission and an agent calls `write_terminal` with a key that is not a named key, or with nothing to write
- **THEN** the call fails as a bad request and no prompt is shown

#### Scenario: Never Allow wins over a malformed request

- **WHEN** Full Terminal Management is Never Allow and an agent calls `write_terminal` with nothing to write
- **THEN** the call fails with `permission_denied`, not as a bad request
