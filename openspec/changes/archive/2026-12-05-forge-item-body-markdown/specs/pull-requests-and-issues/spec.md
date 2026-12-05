## MODIFIED Requirements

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

## ADDED Requirements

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
