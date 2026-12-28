# pull-requests-and-issues Specification

## Purpose
Pull requests and issues from the user's forges, listed on Home and in a
project's Git tab, with a detail preview for the selected item.

## Requirements

### Requirement: Resizable Home detail preview

On Home, the detail preview beside the Pull Requests or Issues list SHALL offer
a resize separator on its left edge. Dragging the separator SHALL resize the
preview as the pointer moves, and releasing SHALL set the chosen width. A drag
SHALL start from the width the preview is drawn at; a cancelled drag, or a
press that does not move, SHALL leave the chosen width unchanged.

#### Scenario: Dragging the preview wider

- **WHEN** the preview is 380 pixels wide and the user drags its separator 100
  pixels to the left
- **THEN** the preview grows with the pointer and after release it is 480
  pixels wide

#### Scenario: A cancelled drag changes nothing

- **WHEN** the user drags the separator and the drag is cancelled before release
- **THEN** the preview returns to its width from before the drag and the chosen
  width is unchanged

#### Scenario: A press without a move changes nothing

- **WHEN** the chosen width is 720 pixels, the preview is drawn narrower, and
  the user presses and releases the separator without moving
- **THEN** the chosen width stays 720 pixels

### Requirement: Home detail preview width from the keyboard

The preview's resize separator SHALL be reachable with Tab. With it focused,
Arrow Left SHALL widen and Arrow Right SHALL narrow the preview by 16 pixels
from the width it is drawn at, within the same bounds as a drag, and SHALL set
the chosen width.

#### Scenario: Resizing with the keyboard

- **WHEN** the user focuses the separator and presses Arrow Left twice, then
  Arrow Right once
- **THEN** the preview is 16 pixels wider than before

### Requirement: Home detail preview width bounds

A width the user sets SHALL be at least 280 pixels, with no maximum of its own,
and the chosen width SHALL be 380 pixels until the user sets one. The preview SHALL be drawn at the
chosen width reduced so that the list keeps at least 320 pixels, and never
narrower than 280 pixels; a remembered width below 280 pixels SHALL be
drawn at 280. Drawing narrower SHALL NOT change the chosen width.

#### Scenario: The width is bounded

- **WHEN** the user drags the separator to less than 280 pixels, or as far left as
  it goes in a Home area 1,600 pixels wide
- **THEN** the preview stops at 280 pixels, or at 1,280 pixels with the list at 320

#### Scenario: The list keeps its room

- **WHEN** the chosen width is 720 pixels and the Home area is 900 pixels wide
- **THEN** the preview is drawn 580 pixels wide and the list keeps 320 pixels

#### Scenario: The chosen width returns when there is room

- **WHEN** the chosen width is 720 pixels, the Home area narrows to 900 pixels,
  and then widens to 1,400 pixels
- **THEN** the preview is drawn 580 pixels wide and then 720 pixels wide

### Requirement: Home detail preview stacks in a narrow area

When the Home area holding the list is narrower than 600 pixels, or the window
is 900 pixels wide or narrower, the preview SHALL be stacked under the list,
with no resize separator and nothing to reach with Tab for resizing.

#### Scenario: A narrow Home tab in a wide window

- **WHEN** a Home tab showing Pull Requests is 560 pixels wide in a 1,600-pixel
  window and the user selects a pull request
- **THEN** the preview is under the list and there is no resize separator

### Requirement: Home detail preview width is remembered on the device

The Pull Requests and Issues sections SHALL share one chosen preview width,
remembered on the device and never stored on the server. Each section SHALL
draw that width within its own bounds.

#### Scenario: One chosen width for both sections

- **WHEN** the user widens the preview in Pull Requests to 480 pixels and then
  selects an issue in Issues, whose area has room for it
- **THEN** the Issues preview is drawn 480 pixels wide

#### Scenario: The width survives a relaunch

- **WHEN** the user sets the preview to 480 pixels and relaunches Terminay on
  that device
- **THEN** the chosen width is 480 pixels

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

### Requirement: Home Issues section

The Home **Issues** section SHALL present the same header, filter, state
control of **Open**, **Closed**, and **All**, and grouping as Pull Requests,
with scope chips **Assigned to me**, **Created by me**, **Mentioned**, and
**All**. Assigned to me SHALL be selected when the section first opens on a
device. Rows SHALL be single lines grouped by repository under the same forge
and `owner/repo` headers as Pull Requests. Each row SHALL show a state mark,
the title truncated with an ellipsis, the number, the labels, the comment count,
and the time since it was updated.

#### Scenario: Issues grouped by repository

- **WHEN** a user opens Home › Issues and has assigned issues in two
  repositories
- **THEN** the issues appear under two headers, each naming the forge and
  `owner/repo`

### Requirement: Matching items to open projects and worktrees

Terminay SHALL match a forge repository to an open project when one of the
project's remotes is claimed for the same origin, owner, and name, comparing
owner and name without regard to case. Terminay SHALL match a pull request to
a worktree of such a project only when the pull request's head repository is
the repository itself and the worktree's branch either has the head branch's
name or tracks `<remote>/<head branch>` on a remote claimed for that
repository. A pull request from a fork SHALL match no worktree. When several
worktrees match, the worktree chip SHALL name the first by project order and
say how many more there are, and Open worktree SHALL let the user choose. When
a repository is open as more than one project, an action that creates a
worktree SHALL let the user choose the project, defaulting to the one most
recently selected. The match SHALL run on the server, and its results SHALL
reach a client only for projects that client is authorized for.

#### Scenario: Worktree tracking the head branch under another name

- **WHEN** a worktree's branch `review-88` tracks `origin/change/13-events` and
  pull request #88's head branch is `change/13-events` in the same repository
- **THEN** #88 shows that worktree's chip

#### Scenario: Fork with a matching branch name

- **WHEN** a pull request from a fork has head branch `main` and a project's
  worktree is on `main`
- **THEN** the pull request shows no worktree chip

#### Scenario: Same repository open twice

- **WHEN** `owner/app` is open as projects App and App Review and a user checks
  out a pull request
- **THEN** the user chooses which project the worktree is created in

### Requirement: Item detail pane

Selecting a row SHALL show the item's detail in a pane beside the list, fetched
from its source on selection. The pane SHALL show the state, repository,
number, title, labels, author, and body. For a pull request it SHALL also show
the head and base branches, the checks with failed and pending checks first,
and the worktree its head is checked out in, if any. For an issue it SHALL
show the most recent comments. Activating a link in the body or a comment, a
check, or the open-on-forge action SHALL open it through the guarded
external-link path.

#### Scenario: Selecting a pull request

- **WHEN** a user selects a pull request row with two failed checks
- **THEN** the detail pane shows its branches and lists the two failed checks
  first

#### Scenario: Script in an issue body

- **WHEN** an issue body contains `<script>alert(1)</script>`
- **THEN** no script element is created, nothing executes, and the pane shows
  the text `alert(1)`

#### Scenario: Link in a comment

- **WHEN** a user activates a link in a recent comment
- **THEN** it opens through the guarded external-link path

### Requirement: Pull request actions

The pull request detail SHALL offer:

- **Open worktree**, when its head branch is checked out in a matched worktree,
  which selects that project and its worktree folder;
- **Check out in new worktree**, when the repository is open as a project, no
  worktree matches, and the head repository is the repository itself, which
  creates a worktree tracking the remote head branch through the server-owned
  worktree creation operation and selects it;
- **Review with agent**, under the same conditions as either of the two above,
  which opens a terminal in the matched worktree, creating the worktree first
  when none matches, running the chosen launcher with an editable review prompt
  that names the pull request number, title, and URL;
- open on the forge.

When worktree creation reports that the branch is already checked out in a
worktree of that project, the action SHALL use that worktree. An action that is
not available SHALL be shown disabled with the reason, such as that the
repository is not open as a project or that the pull request comes from a fork.

#### Scenario: Checking out a pull request

- **WHEN** a user activates Check out in new worktree on pull request #88 whose
  head branch is `change/13-events`
- **THEN** a worktree tracking the remote `change/13-events` is created in that
  project and its folder is selected

#### Scenario: Reviewing a checked-out pull request

- **WHEN** a user confirms Review with agent with Codex on a pull request whose
  head branch is checked out in a worktree
- **THEN** a terminal opens in that worktree running Codex with the confirmed
  prompt, and no worktree is created

#### Scenario: Pull request from a fork

- **WHEN** a pull request's head repository is a fork
- **THEN** Check out in new worktree and Review with agent are disabled and say
  that pull requests from forks cannot be checked out

### Requirement: Start work on an issue

The issue detail SHALL offer **Start work** when the issue's repository is open as
a project. It SHALL show an editable branch name, defaulting to
`issue-<number>-<slug of the title>` of at most 64 characters, the worktree
path the server plans to use, a choice between each available launcher that
accepts an initial prompt and **Shell only**, and, for a launcher, an editable
prompt that names the issue number, title, and URL and quotes the start of its
body. Confirming SHALL create a worktree on a new branch from the
repository's default branch through the server-owned worktree creation
operation, then open a terminal in it running the chosen launcher with the
prompt, or a shell. When the branch already exists and is not checked out,
Start work SHALL say so and offer to use it. When the branch is already checked
out in a worktree of the project, as after a retry, Start work SHALL open the
terminal in that worktree. When the repository is not open as a project, Start
work SHALL be disabled and SHALL say that the repository must be opened as a
project. A failure SHALL be shown with its reason and SHALL leave the panel
open for a retry.

#### Scenario: Starting work with Claude Code

- **WHEN** a user starts work with Claude Code on issue #541, titled "Home
  sidebar: Pull Requests and Issues sections"
- **THEN** a worktree on branch
  `issue-541-home-sidebar-pull-requests-and-issues-sections` is
  created, and a terminal in it runs Claude Code with the prompt

#### Scenario: Shell only

- **WHEN** a user starts work with Shell only
- **THEN** the worktree is created and a shell terminal opens in it with
  nothing typed

#### Scenario: Retrying after the terminal failed

- **WHEN** Start work created the worktree but the terminal could not be
  created, and the user confirms again
- **THEN** no second worktree is created and the terminal opens in the first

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

### Requirement: Empty, signed-out, and failure states

Each list SHALL say plainly why it is empty: no items match the scope; no
account is set up for any forge, with a link to Settings › Extensions; or a
source failed, naming the source and offering Retry. A list with some sources
failing SHALL still show the items from the others.

#### Scenario: No accounts

- **WHEN** no forge source has an account
- **THEN** Home › Pull Requests says no forge account is set up and links to
  Settings › Extensions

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

### Requirement: Checks use the shared status words
A check SHALL read Failed, Working, Done or Stopped, with its mark in the matching colour, and failed checks SHALL stay red. A summary of checks SHALL count them in the same words.

#### Scenario: Two failed checks
- **WHEN** a pull request has two failed checks and one passed
- **THEN** its row says 2 failed in red, and its Checks card lists the two as Failed before the one that is Done

### Requirement: The forms always answer
Review with agent and Start work SHALL be cards of shared fields. Their button SHALL always be pressable, and pressing it with something missing SHALL say what on its field.

#### Scenario: Starting work without a branch name
- **WHEN** a user presses the button with the branch name empty
- **THEN** the field says what is missing and takes focus, and nothing starts

### Requirement: A failed refresh keeps the loaded pull requests and issues
When a refresh of Pull Requests or Issues fails, the loaded items of the same query SHALL stay on show. When accounts fail, each one's loaded items SHALL stay and each answering account's SHALL be its new answer. A source that fails without naming an account SHALL keep all its items. A notice above kept items SHALL say they may be out of date, when they were loaded and why, and offer Retry. The notice SHALL go when a refresh works. A new query SHALL NOT show the previous query's items.

#### Scenario: The forge stops answering
- **WHEN** three pull requests are listed and a refresh fails because the forge does not answer
- **THEN** the three pull requests stay listed under "These pull requests may be out of date", with the time they were last loaded, the reason and Retry

#### Scenario: Retry works
- **WHEN** the user presses Retry and the forge answers
- **THEN** the notice goes and the list shows the new answer

#### Scenario: Nothing was loaded
- **WHEN** the first load of a list fails
- **THEN** the list shows that it could not be loaded, with Retry, and no notice about age

#### Scenario: One of two accounts fails
- **WHEN** a source has accounts on two servers and a refresh is answered by one and not the other
- **THEN** the items of the server that did not answer stay listed, and each item of the other is listed once, as it has just answered

#### Scenario: An item closed on the account that answers
- **WHEN** one account fails and the other no longer returns an item it returned before
- **THEN** that item leaves the list

#### Scenario: A source cannot say which accounts it has
- **WHEN** a source fails without naming an account while another source answers
- **THEN** all the failed source's items stay listed and the other source's items are what it has just answered

### Requirement: Item body and comments are Markdown

The detail pane SHALL render an item's body and each recent comment as
CommonMark with tables and strikethrough. Forge-supplied HTML SHALL NOT be
rendered as HTML: an HTML comment SHALL be hidden, an `<img>` tag SHALL be read
as an image, and any other tag SHALL be left out while the text around it is
still rendered as Markdown.

#### Scenario: Markdown in an issue body

- **WHEN** an issue body contains `## Steps`, `**Issues**`, and a bulleted list
- **THEN** the pane shows a heading, bold text, and a list, without the
  Markdown markers

#### Scenario: Markdown in a comment

- **WHEN** a recent comment contains `**bold**`
- **THEN** the comment shows bold text

#### Scenario: Tag wrapped around an image

- **WHEN** an issue body contains `<p align="center"><img src="attachments/9f"></p>`
- **THEN** the pane shows the image and no `<p` text

#### Scenario: Template comment

- **WHEN** an issue body contains `<!-- Describe the bug -->`
- **THEN** the pane does not show that comment

#### Scenario: Markdown after an image tag

- **WHEN** a body line holds an `<img>` tag and the next line holds
  `**Expected**` with no blank line between them
- **THEN** the pane shows the image followed by bold text

### Requirement: Links in an item body

A link in a body or comment SHALL be resolved against the item's repository
URL on its origin. It SHALL be rendered as a link only when the resolved
target is a credential-free HTTPS URL; any other link SHALL be shown as its
text.

#### Scenario: Relative attachment link

- **WHEN** a Gitea issue body in `acme/app` contains `[log.zip](attachments/7c1)`
- **THEN** the pane shows a `log.zip` link to `<origin>/acme/app/attachments/7c1`

#### Scenario: Script link

- **WHEN** an issue body contains `[click](javascript:alert(1))`
- **THEN** the pane shows no link and nothing executes

### Requirement: Images in an item body

An image in a body or comment SHALL be resolved against the item's repository
URL on its origin. An image on the item's own origin SHALL be loaded through
`forge.image`, one at a time, and shown inline, scaled down to fit the pane.
While it loads, and when it cannot be loaded, the pane SHALL show its alt text
with a note saying so. An image on any other origin SHALL NOT be loaded; it
SHALL be shown as a link, labelled with its alt text, that opens through the
guarded external-link path.

#### Scenario: Gitea attachment in an issue body

- **WHEN** a Gitea issue body in `acme/app` contains
  `<img alt="shot.png" src="attachments/943b">`
- **THEN** the pane loads `<origin>/acme/app/attachments/943b` through the
  Gitea source and shows the image inline with the alt text `shot.png`

#### Scenario: Image on another origin

- **WHEN** an issue body contains `![chart](https://images.example.org/c.png)`
- **THEN** nothing is fetched from `images.example.org`, and the pane shows a
  `chart` link that opens through the guarded external-link path

#### Scenario: Image that cannot be loaded

- **WHEN** an attachment on the item's origin cannot be loaded
- **THEN** the pane shows its alt text and says the image is unavailable, as
  a link to the image on the forge, and the rest of the body is shown

### Requirement: Image size from the tag

An `<img>` tag's `width` and `height` SHALL size the image, still scaled down
to fit the pane, only when each is a whole number of pixels; any other value
SHALL be ignored.

#### Scenario: Retina screenshot

- **WHEN** a Gitea attachment tag gives `width="1648"` and the pane is 600
  pixels wide
- **THEN** the image is shown 600 pixels wide, keeping its aspect ratio

#### Scenario: Width that is not a number

- **WHEN** an `<img>` tag gives `width="100%;position:fixed"`
- **THEN** the width is ignored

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
