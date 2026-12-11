## ADDED Requirements

### Requirement: A workflow's pull request on Home

The Workflows widget, and the Workflows section's columns, Stack cards, List rows, narrow page rows, and narrow workflow page SHALL show the pull request of the folder holding a workflow's terminal, from that folder's worktree properties: its number, its state unless open, and its checks' tone and headline count as the Folders row words them. Every workflow in one folder SHALL show that folder's one pull request. An unrestorable workflow SHALL show none.

#### Scenario: Open pull request with failing checks

- **WHEN** a workflow's terminal is in a folder whose worktree has open pull request #285 with 2 failed, 12 passed, and 2 pending checks
- **THEN** the workflow's column shows a `PR #285` link and `2 failed` in the failed tone, and its Workflows widget row says `PR #285 · 2 failed`

#### Scenario: Running checks

- **WHEN** a workflow's folder has open pull request #285 with 3 pending and 9 passed checks and none failed
- **THEN** the workflow shows `PR #285` and `3 running` in the running tone

#### Scenario: Draft, merged, and closed pull requests

- **WHEN** a workflow's folder has pull request #301 in state `draft`, `merged`, or `closed`
- **THEN** the workflow shows `PR #301` followed by `draft`, `merged`, or `closed`

#### Scenario: Two workflows in one folder

- **WHEN** two terminals with workflows are in a folder whose worktree has open pull request #285
- **THEN** both workflows show `PR #285`

#### Scenario: Pull request changes state

- **WHEN** the extension publishes that a workflow's pull request was merged
- **THEN** the workflow shows `merged` without the user reloading Home

#### Scenario: Pull request goes away

- **WHEN** the extension clears a worktree's properties, or the extension is disabled
- **THEN** that folder's workflows stop showing a pull request

#### Scenario: Unrestorable workflow

- **WHEN** a workflow that could not be restored is in a folder with a pull request
- **THEN** its column shows no pull request, and its heading stays its only control

### Requirement: A workflow's checks are shown only with a pull request

A workflow SHALL show checks only beside a pull request, and SHALL show no checks when every check is skipped or there are none. The checks SHALL NOT be a control on Home; their tooltip and accessible text SHALL give the failed, passed, pending, and skipped counts without offering to show them.

#### Scenario: Branch build without a pull request

- **WHEN** a workflow's folder has a checks summary and no pull request
- **THEN** the workflow shows neither a pull request nor checks

#### Scenario: Every check skipped

- **WHEN** a workflow's folder has open pull request #285 whose 4 checks were all skipped
- **THEN** the workflow shows `PR #285` and no checks count

### Requirement: Opening a workflow's pull request

A column, a Stack card, and the narrow workflow page SHALL show a workflow's pull request as a link whose accessible name names its number, state, and title and says it opens in the browser, with its title and any merge conflict as its tooltip. Activating it with the pointer, Enter, or Space SHALL open its URL through the guarded external-link path and SHALL NOT open the terminal. The Workflows widget, a List row, and a narrow page row, each one control, SHALL show the same facts as text.

#### Scenario: Opening the pull request

- **WHEN** a user activates the pull request link in a workflow's column
- **THEN** the pull request opens in the browser through the guarded external-link path, and the terminal is not opened

#### Scenario: Opening from a Stack card with the keyboard

- **WHEN** a user moves focus to a Stack card's pull request link and presses Enter
- **THEN** the pull request opens in the browser, and the card's terminal is not opened

#### Scenario: Pull request in a widget row

- **WHEN** the Workflows widget lists a workflow whose folder has open pull request #285
- **THEN** the row says `PR #285` in its text, including when the workflow has no current step, and activating the row opens the terminal

#### Scenario: Pull request in a List row

- **WHEN** the Workflows section is in List view and a workflow's folder has merged pull request #301
- **THEN** the row's Pull request column says `PR #301 merged`, and activating the row opens the terminal

#### Scenario: Pull request on a phone

- **WHEN** a phone lists a workflow whose folder has open pull request #285
- **THEN** its row says `PR #285`, and its workflow page shows a `PR #285` link that opens the pull request

### Requirement: A workflow without a pull request

A workflow whose folder has no pull request in its worktree properties SHALL show no pull request and no message about one, whatever the reason. Home SHALL NOT request forge state itself, and the renderer SHALL receive only a pull request's facts and its credential-free HTTPS URL, never a forge credential.

#### Scenario: No pull request

- **WHEN** a workflow's folder has no remote, no pull request for its branch, no forge sign-in, or a forge that cannot be reached
- **THEN** the workflow shows no pull request and no error, and looks as it does without the GitHub or Gitea extension

## MODIFIED Requirements

### Requirement: Opening a workflow's terminal

Each column's heading, the workflow's label, SHALL be the control that opens its terminal, exactly as activating that terminal's row on the dashboard does, including for a terminal in the automation space or in a project another workspace view shows. The heading SHALL be reachable with the keyboard and activated with Enter or Space, and its accessible name SHALL begin with the label's visible text and say that it opens the terminal. No other control SHALL open the terminal or sit beside the heading, so the heading has the header's full width. A column rendered before its terminal went away SHALL do nothing when activated. The section SHALL NOT change any workflow or step, and SHALL NOT type into any terminal.

#### Scenario: Opening the terminal

- **WHEN** a user activates the heading of a column whose terminal is in a project of this window
- **THEN** the project is selected, Home is left, and that terminal is focused

#### Scenario: Opening from the keyboard

- **WHEN** a user moves focus to a column's heading with Tab and presses Enter
- **THEN** that column's terminal opens as it does when the heading is clicked

#### Scenario: The heading uses the header's full width

- **WHEN** a column shows a workflow titled "#839 Too eager wrapping on workflows"
- **THEN** the heading is the only control that opens the column's terminal, and its right edge is the header's content edge, so it wraps only where the column ends

#### Scenario: Spoken name of an untitled workflow

- **WHEN** a workflow has no title and its terminal is titled "issue-35"
- **THEN** its heading's accessible name is "issue-35, open terminal", without the title twice

#### Scenario: Automation terminal

- **WHEN** a user activates the heading of a column whose terminal is in the automation space
- **THEN** Home stays selected and that terminal opens in a Home tab, as from the dashboard

#### Scenario: A pull request link stays clear of the heading

- **WHEN** a column's workflow is in a folder with open pull request #285
- **THEN** the `PR #285` link sits below the progress line, clicking anywhere on it opens the pull request and not the terminal, and the heading still reaches the header's content edge

#### Scenario: Stale column

- **WHEN** a user activates the heading of a column whose terminal was closed a moment before
- **THEN** nothing is opened and no error is shown
