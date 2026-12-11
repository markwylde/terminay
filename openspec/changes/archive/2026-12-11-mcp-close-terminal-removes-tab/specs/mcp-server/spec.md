## MODIFIED Requirements

### Requirement: Project-implicit tool surface

Terminay SHALL expose the following project-implicit tools:

- `get_mcp_capabilities` reports the MCP operations available to the caller.
- `list_terminals` lists terminal panels in scope with opaque handles, display names, state, and active status.
- `read_terminal` reads either a bounded lossless raw-output range or a bounded current terminal-presentation snapshot.
- `search_terminal` searches a bounded current text presentation snapshot and returns bounded matching visual-row context.
- `get_terminal_status` returns canonical activity, attention, cwd, and last-exit information.
- `write_terminal` writes exact validated text to one live terminal.
- `run_command` writes one command and submits it once as a paste followed by Enter, framed with bracketed paste only when the foreground program has enabled it.
- `open_terminal` creates one terminal in the same project. It takes an optional display name, an optional policy-valid cwd, and an optional shell profile id from `list_shell_profiles`. The terminal can optionally be placed beside a tab and optionally brought to the front on the agent's client.
- `close_terminal` ends one terminal and removes its tab, or, when asked, ends it and keeps its tab.
- `focus_terminal` shows one terminal's project, folder, and tab on the agent's client.
- `rename_terminal` changes one terminal's display title.
- `update_terminal` changes one terminal tab's icon, colour, note, and activity tracking.
- `split_terminal` creates exactly one new terminal beside a target terminal on the agent's client.
- `wait_for_idle` waits for bounded canonical terminal inactivity.
- `wait_for_command` waits for the next structured command completion and returns bounded exit information.
- `wait_for_attention` waits for the next canonical needs-attention signal.
- The view and folder tools of the MCP workspace view.

A shell profile given to `open_terminal` SHALL be resolved as the New Terminal action resolves a chosen profile, and an unknown or unavailable profile SHALL fail without creating a terminal. A tool SHALL report a view change only when the agent's client has applied it, and its result SHALL carry that client's layout afterwards.

#### Scenario: Listing terminals

- **WHEN** an agent calls `list_terminals`
- **THEN** it receives opaque handles, display names, state, and active status for terminal panels in scope

#### Scenario: Focusing a terminal

- **WHEN** an agent calls `focus_terminal`
- **THEN** the agent's client shows that terminal's project, folder, and tab in front, and no other client's view changes

#### Scenario: Splitting a terminal

- **WHEN** an agent calls `split_terminal` with `direction: "right"`
- **THEN** exactly one new terminal is created, the agent's client shows it in a new pane to the right of the target, and the result carries the new terminal's handle and the resulting layout

#### Scenario: Opening without taking focus

- **WHEN** an agent calls `open_terminal` without `focus`
- **THEN** the terminal is created and the tab in front on the agent's client is unchanged

#### Scenario: Opening and focusing

- **WHEN** an agent calls `open_terminal` with `focus: true`
- **THEN** the agent's client shows the new terminal in front, including when it is in another project or the automation space

#### Scenario: Opening with a shell profile

- **WHEN** an agent calls `open_terminal` with the id of a durable bash profile
- **THEN** the terminal launches with that profile

#### Scenario: Unknown shell profile

- **WHEN** an agent calls `open_terminal` with a profile id that does not exist
- **THEN** the call fails and no terminal is created

#### Scenario: Placement without a client

- **WHEN** an agent calls `split_terminal` and no agent's client is reachable
- **THEN** the terminal is still created, and the result reports `placed: false` with the reason instead of a layout

#### Scenario: Running a multiline command

- **WHEN** an agent calls `run_command` with multiline input and the foreground program has enabled bracketed paste
- **THEN** the command is written once using bracketed paste and submitted once

#### Scenario: Running a command where bracketed paste is off

- **WHEN** an agent calls `run_command` and the foreground program has not enabled bracketed paste
- **THEN** the command is written without bracketed-paste markers, each line break is sent as a carriage return, and the command is submitted with a final carriage return

#### Scenario: Leading assignment in a shell without bracketed paste

- **WHEN** an agent calls `run_command` with `X=1 sh -c 'echo $X'` in a shell that has not enabled bracketed paste
- **THEN** the shell reads the assignment as an assignment and prints `1`

## ADDED Requirements

### Requirement: Closing a terminal

`close_terminal` SHALL take an optional boolean `keep_tab`, `false` when left out, and SHALL end the target terminal's session. With `keep_tab` false it SHALL then remove the terminal's tab from the workspace, without the close protection a person closing the tab meets and without needing the agent's client. With `keep_tab` true the tab SHALL stay, showing the terminal's last output marked as ended, as any ended terminal's tab does. Its result SHALL be `{ terminal, closed: true, tab_kept }`, where `tab_kept` says whether a tab for the terminal still shows.

#### Scenario: Closing removes the tab

- **WHEN** an agent calls `close_terminal` without `keep_tab` on a running terminal
- **THEN** the terminal's session ends, its tab disappears from every client, the result has `tab_kept: false`, and once its process has exited the terminal is no longer listed by `list_terminals`

#### Scenario: Closing a busy terminal without close protection

- **WHEN** an agent calls `close_terminal` on a terminal running a foreground program that closing the tab by hand would ask about
- **THEN** no close-protection prompt is shown, the session ends, and the tab is removed

#### Scenario: MCP permission still applies

- **WHEN** `close_terminal` is set to Ask Permission and an agent calls it
- **THEN** the approval prompt says whether the tab will be kept or removed, and nothing happens until the user approves

#### Scenario: Closing with no client reachable

- **WHEN** a headless bot calls `close_terminal` and no agent's client is reachable
- **THEN** the session ends and the tab is removed

#### Scenario: Keeping the tab for audit

- **WHEN** an agent calls `close_terminal` with `keep_tab: true`
- **THEN** the terminal's session ends, its tab stays open showing its last output marked as ended, the terminal is still listed and readable, and the result has `tab_kept: true`

#### Scenario: Cleaning up a kept tab later

- **WHEN** an agent calls `close_terminal` without `keep_tab` on a terminal the server still lists whose session already ended and whose tab still shows
- **THEN** the tab is removed and the result has `tab_kept: false`

#### Scenario: A terminal with no tab

- **WHEN** an agent calls `close_terminal`, with or without `keep_tab`, on a terminal that has no tab
- **THEN** the session ends and the result has `closed: true` and `tab_kept: false`

#### Scenario: The tab is closed meanwhile

- **WHEN** a client closes the terminal's tab while `close_terminal` is ending the session
- **THEN** the call succeeds with `tab_kept: false`

#### Scenario: An invalid keep_tab

- **WHEN** an agent calls `close_terminal` with a `keep_tab` that is not a boolean
- **THEN** the call fails with `bad_request`, and neither the session nor the tab changes

#### Scenario: A terminal outside the caller's scope

- **WHEN** an agent calls `close_terminal` on a terminal its capability does not reach
- **THEN** the call fails, and neither the session nor the tab changes

#### Scenario: The session cannot be ended

- **WHEN** an agent calls `close_terminal` and ending the session fails
- **THEN** the call fails and the tab stays in place

#### Scenario: The tab cannot be removed

- **WHEN** the session ends but the workspace refuses to remove the tab
- **THEN** the call fails with an error saying the terminal ended and its tab could not be removed
