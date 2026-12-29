## MODIFIED Requirements

### Requirement: Communication UI

Chat SHALL show the bot's shared message log with paginated history, explicit pending/failure states, message controls and inline durable attachments. Each message SHALL show its own author avatar, author name and the time it was posted, so consecutive messages from one author remain distinct. Session selection SHALL open execution details without changing chat history. Provider messages and provider-reported tool use SHALL remain in execution details. The native CLI runtime filters private reasoning before it reaches those details. The only tool use Chat shows is the action entries the server records (see Terminay actions in the message log). New chat and conversation continuation SHALL not define ordinary messaging behavior. Schedules and events SHALL start fresh executions with the same runtime tools and communication log.

Each device SHALL remember, per bot, the last message it has read. When Chat opens with bot messages posted after that point, a labelled divider SHALL mark where they begin, and SHALL stay in place for the rest of that visit. Leaving Chat, closing or leaving the bot tab, hiding the window, or sending a message SHALL mark every loaded message read. A bot this device has never shown SHALL start with every message read.

The composer SHALL offer an attach button that opens a picker for files of any type. Files dropped onto the composer, and files pasted into it, SHALL be added the same way. The composer SHALL classify each file by its content, never by its claimed type or name. Each pending file SHALL show before sending with a remove control: PNG, JPEG, GIF or WebP content as a thumbnail, and any other file as a chip with a file icon, its name and its size. Send SHALL be enabled when the draft has text or at least one pending file, and no pending image is unanswered. The composer SHALL refuse a fifth file or any non-image file over 5 MiB with an inline message, and leave the other pending files unchanged. An image over 2 MiB SHALL be handled as Large images ask before they are sent states. Sending SHALL clear the draft text and pending files at once, and hand them to the message as Messages send at once states. When the outcome of a send is unknown, a retry SHALL reuse the same idempotency key and any tokens already obtained, so the message is not duplicated. User and bot messages SHALL show image attachments inline, video attachments as inline players, audio attachments as inline mini players, and every other attachment as a file chip with its name and size. Activating an inline image, or a file chip for an attachment that has a preview kind, SHALL open the attachment in a preview tab as Attachment preview tabs states. Such a chip SHALL also carry a download control, and activating that control SHALL save the attachment's bytes through the host's save flow without opening a preview. Activating a file chip for an attachment that has no preview kind, or an audio player's download button, SHALL save the attachment's bytes through the host's save flow. An attachment that has no preview kind and is not an image, a video or audio SHALL never be rendered or opened in the workspace.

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

#### Scenario: A previewable file opens in a tab

- **WHEN** a bot message carries `xclio-rack-3d.html` and the user activates its chip anywhere but the download control
- **THEN** a preview tab titled `xclio-rack-3d.html` opens in front and renders the page
- **AND** no save dialog opens

#### Scenario: Previewing from a thread panel

- **WHEN** a reply in an open thread panel carries `notes.md` and the user activates its chip
- **THEN** a preview tab for `notes.md` opens in front and the thread panel stays open

#### Scenario: The download control still saves

- **WHEN** the user activates the download control on the chip for `diagram.svg`
- **THEN** the attachment's exact bytes are saved through the host's save flow and no preview tab opens

#### Scenario: Activating an inline image

- **WHEN** the user activates an inline image attachment in Chat or in a thread panel
- **THEN** the image opens in a preview tab

#### Scenario: Active content is only downloaded

- **WHEN** a message carries active content that has no preview kind, such as `build.js` or `feed.xml`
- **THEN** it shows as a file chip without a separate download control, and activating the chip saves it without rendering or opening it in the workspace

#### Scenario: Download fails

- **WHEN** reading a file attachment fails while the user activates a chip that saves, or a chip's download control
- **THEN** the chip shows the error and the chat stays usable

#### Scenario: Too many or invalid files

- **WHEN** four files are pending and the user adds another, or adds a non-image file over 5 MiB
- **THEN** the composer shows an inline message and leaves the pending files unchanged

#### Scenario: Send fails

- **WHEN** an upload or the post is refused
- **THEN** the message shows in the chat log as not sent, with the error, Retry and Discard
- **AND** the composer stays empty, or keeps only what the user typed after sending
