## ADDED Requirements

### Requirement: Scopes stay on one line on a phone

On a compact workspace the scopes of Pull requests and of Issues SHALL be one
line that never scrolls sideways, wraps or shrinks its labels. When the scopes
and their counts do not fit the page's width, they SHALL be offered as one
choice that names the selected scope and its count and opens the list of scopes.
Choosing a scope SHALL do the same either way.

#### Scenario: Scopes that fit

- **WHEN** the Pull requests page is 390 pixels wide and its four scopes fit
- **THEN** the scopes are shown as one line of tabs with no sideways scroll

#### Scenario: Scopes that do not fit

- **WHEN** the Issues page is 320 pixels wide and its scopes with their counts
  are wider than the page
- **THEN** one choice shows the selected scope and its count, and nothing on the
  page scrolls sideways

#### Scenario: Choosing from the folded scopes

- **WHEN** the scopes are folded and the user opens the choice and picks
  "Created by me"
- **THEN** the list shows the issues the user created and the choice names
  "Created by me"

## MODIFIED Requirements

### Requirement: Home Pull Requests section

The Home **Pull requests** section SHALL present a header naming the section
with a count of shown pull requests, repositories, and accounts, and a toolbar
with a text filter, scope chips **Needs my review**, **Mine**, **Involved**, and
**All**, each with its count of open pull requests, a **State** control of
**Open**, **Merged**, and **All**, and a **Group** control of **Repo** and
**None**. Needs my review SHALL be selected when the section first opens on a
device, and the device SHALL remember the last scope, state, and grouping.
Rows SHALL be ordered by most recently updated first. Grouped by repository,
each group SHALL be headed by its forge's name and mark, its `owner/repo`, and
its row count. Each row SHALL show a state mark (open, draft, merged, or
closed), the title on one line truncated with an ellipsis, the number, the
author, the checks summary when known, the time since it was updated, its labels
in their colours, and a worktree chip when its head branch is checked out in a
worktree of an open project. With grouping off, each row SHALL also name its
repository. When a source's `all` reach is `owners`, the All chip SHALL say
that it covers the account's own and its organisations' repositories for that
forge.

#### Scenario: Opening the section

- **WHEN** a user opens Home › Pull requests on a device for the first time
- **THEN** Needs my review is selected, rows are grouped by repository, and
  each group is headed by its forge and `owner/repo`

#### Scenario: Branch checked out locally

- **WHEN** a pull request's head branch is the branch of a worktree in an open
  project named Forum
- **THEN** its row shows a worktree chip reading Forum

### Requirement: Project Git tab

A project's Git left-column tab SHALL hold two sidebar panes, **Issues** and
**Pull requests**, in that order by default, each present only while a claiming
source serves that kind. Each pane SHALL have a title row with its count of
open items, a collapse control, a reorder grip, and a resize separator between
expanded panes, presented as the project's right sidebar panes are. The panes'
order, collapse state, and heights SHALL be remembered on the device. The
Pull requests pane SHALL list the repository's open pull requests, with a
**This worktree** group first holding the pull request matched to the selected
folder's worktree, then **Open**, then **Recently merged** with at most five
merged pull requests. The Issues pane SHALL list the repository's open issues.
Rows SHALL be single-line list rows in the style of the sidebar's other panes:
the state mark, the title truncated with an ellipsis, the number, a mark when
the head branch is checked out in a worktree, and the checks summary as an
icon; the row's tooltip SHALL name the head and base branches and where the
branch is checked out. Group labels SHALL be drawn as the sidebar's group
headers are.

For a client whose authorization is not bound to a project, each pane's title
row SHALL offer **Show all on Home**. Activating a row SHALL select Home and
open its Pull requests or Issues section filtered to that repository with the
item selected, and activating Show all on Home SHALL do the same with no item
selected. For a client bound to the project, which has no Home sections, there
SHALL be no Show all on Home action, and activating a row SHALL open the item's
detail, with its actions, in place of that pane's list, with a way back to the
list.

#### Scenario: Selecting a project pull request

- **WHEN** a user activates pull request #535 in a project's Pull requests pane
- **THEN** Home is selected, its Pull requests section shows that repository's
  pull requests, and #535 is selected

#### Scenario: Project-bound client selects a pull request

- **WHEN** a remote client bound to the project activates pull request #535
- **THEN** the Pull requests pane shows #535's detail and Home is not selected

#### Scenario: Current worktree first

- **WHEN** the selected folder's worktree branch has open pull request #535
- **THEN** #535 appears under This worktree above every other pull request

#### Scenario: Rearranging the panes

- **WHEN** a user collapses Issues and moves Pull requests above it
- **THEN** Pull requests is first, Issues shows only its title row, and both
  stay that way when the project is opened again on that device
