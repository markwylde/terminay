## ADDED Requirements

### Requirement: Pull request and issue section views

The Home Pull Requests and Issues sections SHALL be collection pages. Each SHALL offer **List** and **Grid**, open in List, and remember its own choice. List shows the rows the section's requirement describes. Grid SHALL show one card per item, with:

- its state mark;
- its title, on up to two lines;
- its number and author;
- its repository, when not grouped by Repo;
- its checks summary, when known;
- its labels;
- its worktree chip;
- how long since it was updated.

Pressing a card SHALL select the item and open its detail pane, as pressing its row does. Grouping by repository SHALL apply to both views.

#### Scenario: Pull requests as cards
- **WHEN** a user switches Pull requests to Grid while grouped by Repo
- **THEN** each repository group shows one card per pull request, and pressing a card opens its detail pane

#### Scenario: Issues keep their own view
- **WHEN** Pull requests is switched to Grid
- **THEN** Issues still opens in List

### Requirement: Pull request and issue text filter

The Pull Requests and Issues sections SHALL offer a search, opened from the header's Search button. It narrows the loaded items to those whose title, number, author, repository or labels contain the entered text, case-insensitively. It SHALL apply in every view and to the items of the chosen scope, state and account. It SHALL NOT be remembered across reloads. While it hides every loaded item, the section SHALL say that nothing loaded matches and offer to clear the filter, and Load more SHALL stay offered when more items exist. An open detail pane SHALL stay open while its item is filtered out.

#### Scenario: Filtering by text
- **WHEN** a user types "WebSocket" into the Issues filter
- **THEN** only issues whose title, number, author, repository or labels contain "websocket" in any case are shown

#### Scenario: Nothing matches
- **WHEN** the filter text matches no loaded pull request
- **THEN** the section says no loaded pull requests match and offers Clear filter

#### Scenario: Not remembered
- **WHEN** a user filters Issues and the client reloads
- **THEN** the Issues filter is empty

## MODIFIED Requirements

### Requirement: Pull request and issue screens are built from shared parts in cards

The Pull Requests and Issues sections, a pull request and an issue SHALL be built from the shared parts. The section's header SHALL carry its count, with a + while more can be loaded, then Search, Filter, Display, its Updated time and Refresh. Filter SHALL hold Scope, State and, with two or more accounts, Account; each asks the forge for one choice at a time, so pressing a choice replaces the one that is on and pressing it again returns to all. A repository the section was opened for, from a project's pane, SHALL be a chip naming the repository that removes it. Display SHALL hold Layout (List, Grid) and Group. Each repository SHALL be headed by the shared folding group heading, and SHALL hold either a card with one row per item, in List, or a grid of item cards, in Grid. Each item shows its state mark, labels, checks and worktree. A pull request or an issue SHALL show its facts, its checks, its actions, its description and its recent comments as named cards.

#### Scenario: A repository with two pull requests
- **WHEN** a user opens Pull Requests in List with two open pull requests in one repository
- **THEN** a card under the repository's heading holds two rows, each with its state mark, number, author and labels

#### Scenario: A disabled action
- **WHEN** a pull request cannot be checked out
- **THEN** the action is dimmed and its reason is said under it

#### Scenario: Opened for one repository
- **WHEN** a user activates Show all on Home in a project's Pull Requests pane for markwylde/terminay
- **THEN** the section shows a markwylde/terminay chip, and removing it shows every repository
