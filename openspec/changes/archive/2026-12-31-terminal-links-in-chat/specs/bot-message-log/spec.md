## ADDED Requirements

### Requirement: Bot messages can reference terminal tabs

A supported terminal reference in a bot's top-level post or thread reply SHALL appear as a block at its place in the text. A bot with Terminay control SHALL be able to copy a reference from its authorized terminal listing. Rendering SHALL depend on the reader's access to the exact target. Chat tools SHALL return no terminal metadata or action authority from posting or reading a reference.

#### Scenario: A bot posts a terminal with its update

- **WHEN** a bot copies a reference from the authorized listing for a session that has a workspace terminal tab and posts it between two lines of text
- **THEN** the row appears between those lines in Chat, and the notification contains the words without the tag

#### Scenario: A reply mixes references with code

- **WHEN** a bot posts a reply that includes a reference in a sentence and a terminal tag in a code span or block
- **THEN** the Thread panel draws the reference as a row between the surrounding words and shows the example as written

#### Scenario: Unsupported or excess tags

- **WHEN** a human posts tag syntax, or a bot includes malformed markup or more than 20 well-formed terminal references
- **THEN** human and malformed tags stay literal and terminal references after the first 20 are omitted, with the surrounding text and any independent workflow references preserved

#### Scenario: Terminal-only excerpt

- **WHEN** a notification, excerpt or thread summary is made from a bot post consisting only of terminal references
- **THEN** its text says “Terminal link” without markup, IDs or a resolved terminal title

#### Scenario: A bot without Terminay control quotes a reference

- **WHEN** a bot without Terminay control copies a valid reference into its reply
- **THEN** an authorized reader can open the terminal, and the bot receives only ordinary chat data

#### Scenario: No workspace terminal tab

- **WHEN** the authorized terminal listing includes a session that has no workspace terminal tab
- **THEN** the entry offers no terminal reference

### Requirement: A terminal reference follows its tab

A reference SHALL fill its message's content width without a width cap and occupy one compact row. An available row SHALL show the terminal's live title, icon and activity dot with a visible status word, honoring the tab's indicator settings. Changes SHALL preserve the message's edit state, unread state and reading position. A missing or inaccessible tab SHALL display an inert “Terminal unavailable” row without target details.

#### Scenario: Only the referenced terminal changes the row

- **WHEN** two open projects have a terminal named “Build” and the terminal named by the row becomes active while the other is idle
- **THEN** the row follows the referenced tab's indicator without changing the message state or scroll position

#### Scenario: The tab changes appearance

- **WHEN** the referenced tab is renamed or given a new icon, or its activity tracking is turned off
- **THEN** the row follows the title and icon and hides activity when tracking is off

#### Scenario: Initial workspace loading

- **WHEN** the message is drawn before the reader's workspace inventory is ready
- **THEN** an inert placeholder holds the row's place until the reference can be resolved

#### Scenario: A closed or inaccessible tab

- **WHEN** the tab is closed or the reader cannot access it
- **THEN** the row says “Terminal unavailable” at the same width and exposes no tab metadata or focusable action

#### Scenario: A long terminal title in a narrow pane

- **WHEN** an available reference's text does not fit the single row
- **THEN** the text truncates within the row while the icon, status mark, status word and navigation affordance stay visible, and the action's accessible name includes the full title

### Requirement: Opening a terminal reference focuses its exact tab

Clicking anywhere on an available row or activating it with Enter or Space SHALL reveal and focus that terminal. Resolution SHALL use the reader's authorized inventory on the message's server and a stable per-terminal-instance identity. Workspace navigation SHALL use the resolved tab's current project and folder. Activating a stale reference SHALL leave selection unchanged.

#### Scenario: Another project has the same tab title

- **WHEN** a user activates a terminal reference in a thread while another project with an identically titled tab was last active
- **THEN** the workspace switches to the referenced terminal's project and folder and focuses and reveals that terminal, including in a narrow touch layout

#### Scenario: A reference survives a project move

- **WHEN** a referenced terminal is moved to another project and remains available to the reader
- **THEN** the same reference opens it in its new project

#### Scenario: A reused handle cannot redirect an old message

- **WHEN** a terminal instance closes and a later server run assigns the same handle to a different terminal instance
- **THEN** the old reference is unavailable and activating it cannot change selection

#### Scenario: A different server has the same handle

- **WHEN** the message's server has no matching instance and another server has a terminal with the same handle
- **THEN** the reference is unavailable and never resolves on the other server
