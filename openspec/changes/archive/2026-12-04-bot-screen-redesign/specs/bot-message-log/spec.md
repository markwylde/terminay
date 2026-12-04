## MODIFIED Requirements

### Requirement: Communication UI

Chat SHALL show the bot's shared message log with paginated history, explicit pending/failure states, message controls and inline durable attachments. Each message SHALL show its own author avatar, author name and the time it was posted, so consecutive messages from one author remain distinct. Session selection SHALL open execution details without changing chat history. Raw thoughts, provider output and provider-reported tool use SHALL remain in execution details; the only tool use Chat shows is the action entries the server records (see Terminay actions in the message log). New chat and conversation continuation SHALL not define ordinary messaging behavior. Schedules and events SHALL start fresh executions with the same runtime tools and communication log.

Each device SHALL remember, per bot, the last message it has read. When Chat opens with bot messages posted after that point, a labelled divider SHALL mark where they begin, and SHALL stay in place for the rest of that visit. Leaving Chat, closing or leaving the bot tab, hiding the window, or sending a message SHALL mark every loaded message read. A bot this device has never shown SHALL start with every message read.

The composer SHALL offer an attach button that opens a picker for files of any type. Files dropped onto the composer, and files pasted into it, SHALL be added the same way. The composer SHALL classify each file by its content, never by its claimed type or name. Each pending file SHALL show before sending with a remove control: PNG, JPEG, GIF or WebP content as a thumbnail, and any other file as a chip with a file icon, its name and its size. Send SHALL be enabled when the draft has text or at least one pending file, and no pending image is unanswered. The composer SHALL refuse a fifth file or any non-image file over 5 MiB with an inline message, and leave the other pending files unchanged. An image over 2 MiB SHALL be handled as Large images ask before they are sent states. Pending files SHALL be cleared once the message is posted and kept if posting fails. When the outcome of a send is unknown, a retry SHALL reuse the same idempotency key and any tokens already obtained, so the message is not duplicated. User and bot messages SHALL show image attachments inline, video attachments as inline players, audio attachments as inline mini players, and every other attachment as a file chip with its name and size. Activating a file chip or an audio player's download button SHALL save the attachment's bytes through the host's save flow; an attachment that is not an image, a video or audio SHALL never be rendered or opened in the workspace.

#### Scenario: Read execution details

- **WHEN** a user selects a recent execution
- **THEN** its diagnostics open separately and the shared chat log remains intact

#### Scenario: Provider tool use stays in details

- **WHEN** an execution runs a shell command through its provider's own shell tool
- **THEN** Chat shows no row for it, and the call appears in that execution's details

#### Scenario: Consecutive bot messages

- **WHEN** a bot posts three messages in a row
- **THEN** Chat shows three messages, each with the bot's avatar, its name and its own posting time

#### Scenario: Unread divider

- **WHEN** a bot posts two messages while the user is on another screen, and the user then opens Chat
- **THEN** a divider labelled with the count of new messages appears directly above the first of them

#### Scenario: Read on leave

- **WHEN** the user opens Chat with unread messages, then brings the bot's settings tab forward and returns to Chat
- **THEN** no divider is shown

#### Scenario: Long unread run

- **WHEN** Chat opens with unread messages taller than the message viewport
- **THEN** the viewport starts with the divider near its top rather than at the bottom

#### Scenario: Enter Chat with delayed images

- **WHEN** Chat becomes visible with no unread messages and message images load after the initial history render
- **THEN** the message viewport starts at the bottom and stays there as the content grows, without scroll animation
- **AND** manually scrolling up suspends automatic following until the user returns to the bottom or re-enters Chat
- **AND** browser layout/anchoring scroll events do not count as manual history scrolling
- **AND** the existing Sessions labels are retained

#### Scenario: Attach with the button

- **WHEN** the user clicks the attach button and chooses an image
- **THEN** a thumbnail of the image appears in the composer with a remove control

#### Scenario: Attach a zip

- **WHEN** the user clicks the attach button and chooses `logs.zip`
- **THEN** a chip with a file icon, `logs.zip` and its size appears in the composer with a remove control

#### Scenario: Misleading type

- **WHEN** the user attaches a 3 MiB zip named `x.png` whose claimed type is `image/png`, and a PNG whose claimed type is empty
- **THEN** the zip is accepted and shown as a file chip, and the PNG is shown as a thumbnail without a prompt when it is 2 MiB or smaller

#### Scenario: Drop and paste

- **WHEN** the user drops a file onto the composer or pastes a file from the clipboard
- **THEN** the file is added to the pending files, an image as a thumbnail and any other file as a chip
- **AND** pasting plain text still inserts the text into the draft

#### Scenario: Remove before sending

- **WHEN** the user removes a pending thumbnail or file chip
- **THEN** that file is not sent with the message

#### Scenario: Send image only

- **WHEN** the draft is empty and one image is pending and the user presses Enter
- **THEN** a user message with that image and no text appears in the chat log
- **AND** the composer clears its pending files

#### Scenario: Send a file

- **WHEN** the user sends a message with `logs.zip` pending
- **THEN** the user message shows a chip with `logs.zip` and its size
- **AND** activating the chip saves the archive's exact bytes through the host's save flow

#### Scenario: Active content is only downloaded

- **WHEN** a user message carries an HTML or SVG file
- **THEN** it shows as a file chip, and activating the chip saves it without rendering or opening it in the workspace

#### Scenario: Download fails

- **WHEN** reading a file attachment fails while the user activates its chip
- **THEN** the chip shows the error and the chat stays usable

#### Scenario: Too many or invalid files

- **WHEN** four files are pending and the user adds another, or adds a non-image file over 5 MiB
- **THEN** the composer shows an inline message and leaves the pending files unchanged

#### Scenario: Send fails

- **WHEN** an upload or the post is refused
- **THEN** the composer shows the error and keeps the draft text and pending files

### Requirement: What acknowledges bot posts

Each of the following SHALL acknowledge a bot's posts through the latest sequence it observed:

- a client showing that bot's Chat in a visible window;
- a bot post arriving while a client shows that Chat in a visible window;
- a user posting to that bot;
- dismissing the bot's notification, or **Clear all**.

A bot tab that is not in front, a Chat in a hidden window, and a bot's settings tab SHALL NOT acknowledge.

#### Scenario: Viewing on another device

- **WHEN** Bird's notification is published and a user opens Bird's Chat on a phone
- **THEN** the notification is removed on the phone and on the desktop

#### Scenario: Post while Chat is visible

- **WHEN** a user is viewing Bird's Chat in a visible window and Bird posts
- **THEN** that post is acknowledged and no notification is shown

#### Scenario: Hidden window

- **WHEN** Bird's tab is in Chat in a window that is hidden, and Bird posts
- **THEN** the post is not acknowledged and Bird's notification is published

#### Scenario: Dismissal races a post

- **WHEN** a user dismisses Bird's notification covering sequence 7 while Bird posts at sequence 8
- **THEN** sequence 8 remains unacknowledged and Bird holds a notification for it

### Requirement: Action links

A row with a link target SHALL offer one link named for the kind: Open project, Open terminal, Open workflow, Open automation, Open workflow template, Open triggers, Open settings or Open memories. Activating it SHALL reveal the target on the bot's server through the workspace's existing navigation, the same way choosing it elsewhere in the workspace does. A project or terminal SHALL be revealed as Tabs reveals it, a terminal's workflow by revealing its terminal, an automation in Automations, a workflow template or Settings in Settings, a trigger by bringing the bot's settings tab forward on Triggers, and the memory index by bringing it forward on Memories with the index selected.

When the window holds the inventory the target belongs to (the projects and terminals of the server it shows) and that inventory no longer has the target, activating the link SHALL say so in the row and change nothing else. An automation or workflow template is opened on its own page, which says when it no longer exists. A terminal on a server whose panels the window does not hold SHALL be revealed by revealing its project, as the dashboard does for such a server's agents. When the target lives in Settings and the window shows a different server than the bot's, the row SHALL say it is not available from this window.

#### Scenario: Open the created terminal

- **WHEN** Chat shows a done action row for `open_terminal` and the user activates Open terminal
- **THEN** the workspace reveals that terminal as choosing it in Tabs does

#### Scenario: Target gone

- **WHEN** the user activates Open project on a row whose project has since been closed
- **THEN** the row says the project no longer exists and the view does not change

#### Scenario: Open triggers

- **WHEN** the user activates Open triggers on a row for `triggers_create`
- **THEN** the bot's settings tab comes forward on its Triggers tab

#### Scenario: Open memories

- **WHEN** the user activates Open memories on a Remembered row
- **THEN** the bot's settings tab comes forward on Memories with the memory index selected, where the user can edit or remove the recorded line

### Requirement: Reply in thread

Each top-level message in Chat SHALL offer **Reply in thread**, both as an action shown on the message while the pointer is over it or focus is within it, and as an item of its message menu after Quote. A reply SHALL NOT offer Reply in thread. A root with replies SHALL show a reply bar beneath it naming who has replied, the reply count and when the latest reply was posted; activating the reply bar SHALL open that thread. The reply bar SHALL be marked new when the thread's latest bot reply was posted after this device's read position for that bot, until that thread is opened on this device. Thread replies SHALL NOT appear in the main stream, and the unread divider SHALL count top-level messages only.

#### Scenario: Start a thread from the hover action

- **WHEN** the user points at a bot message and activates Reply in thread
- **THEN** the thread panel opens for that message
- **AND** its composer does not have focus

#### Scenario: Reply bar

- **WHEN** a root has three replies, the latest from the bot five minutes ago
- **THEN** the reply bar under it shows the bot's avatar, "3 replies" and the latest reply's time

#### Scenario: New replies while away

- **WHEN** the bot replies in thread M while the user is on another screen, and the user then opens Chat
- **THEN** M's reply bar is marked new and the main stream gains no message for the reply

#### Scenario: Only the user replied since

- **WHEN** thread M's only bot reply is older than this device's read position and the user has replied since
- **THEN** M's reply bar is not marked new
