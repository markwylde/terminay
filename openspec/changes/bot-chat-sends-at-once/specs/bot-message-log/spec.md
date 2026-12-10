## MODIFIED Requirements

### Requirement: Communication UI

Chat SHALL show the bot's shared message log with paginated history, explicit pending/failure states, message controls and inline durable attachments. Each message SHALL show its own author avatar, author name and the time it was posted, so consecutive messages from one author remain distinct. Session selection SHALL open execution details without changing chat history. Raw thoughts, provider output and provider-reported tool use SHALL remain in execution details; the only tool use Chat shows is the action entries the server records (see Terminay actions in the message log). New chat and conversation continuation SHALL not define ordinary messaging behavior. Schedules and events SHALL start fresh executions with the same runtime tools and communication log.

Each device SHALL remember, per bot, the last message it has read. When Chat opens with bot messages posted after that point, a labelled divider SHALL mark where they begin, and SHALL stay in place for the rest of that visit. Leaving Chat, closing or leaving the bot tab, hiding the window, or sending a message SHALL mark every loaded message read. A bot this device has never shown SHALL start with every message read.

The composer SHALL offer an attach button that opens a picker for files of any type. Files dropped onto the composer, and files pasted into it, SHALL be added the same way. The composer SHALL classify each file by its content, never by its claimed type or name. Each pending file SHALL show before sending with a remove control: PNG, JPEG, GIF or WebP content as a thumbnail, and any other file as a chip with a file icon, its name and its size. Send SHALL be enabled when the draft has text or at least one pending file, and no pending image is unanswered. The composer SHALL refuse a fifth file or any non-image file over 5 MiB with an inline message, and leave the other pending files unchanged. An image over 2 MiB SHALL be handled as Large images ask before they are sent states. Sending SHALL clear the draft text and pending files at once, and hand them to the message as Messages send at once states. When the outcome of a send is unknown, a retry SHALL reuse the same idempotency key and any tokens already obtained, so the message is not duplicated. User and bot messages SHALL show image attachments inline, video attachments as inline players, audio attachments as inline mini players, and every other attachment as a file chip with its name and size. Activating a file chip or an audio player's download button SHALL save the attachment's bytes through the host's save flow; an attachment that is not an image, a video or audio SHALL never be rendered or opened in the workspace.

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
- **THEN** the message shows in the chat log as not sent, with the error, Retry and Discard
- **AND** the composer stays empty, or keeps only what the user typed after sending

## ADDED Requirements

### Requirement: Messages send at once

Sending from a bot chat composer, by Enter or the send button, SHALL clear its text and pending files at once and show the message at the end of the chat log, or of the thread for a reply, as a user message marked as sending. The composer SHALL never wait on a post. A chat's messages SHALL be posted one at a time in the order sent, each with its own idempotency key, so a later message never carries an earlier one's text.

#### Scenario: Typing on while a post is answered

- **WHEN** the server is slow to answer, and the user types "first", presses Enter, types "second" and presses Enter again
- **THEN** the composer is empty after each Enter
- **AND** the server receives two posts, "first" and then "second", and never "firstsecond"

#### Scenario: Pressing Enter again after the first post is answered

- **WHEN** the user sends "first", types "second" while the post is pending, and presses Enter after "first" appears as sent
- **THEN** the second post's text is "second"

#### Scenario: Sending state

- **WHEN** the user sends "first" and the server has not yet answered
- **THEN** "first" shows at the end of the chat log under the user's name, marked as sending

#### Scenario: Thread reply typed on

- **WHEN** in a thread panel the user sends "one", types "two" while it is pending, and sends again
- **THEN** the server receives replies "one" and "two" in that thread

### Requirement: A sent message shows once

When a post is answered, its sending message SHALL be replaced by the stored message. The chat SHALL never show one message both as sending and as stored, including when the server announces the stored message before it answers the post.

#### Scenario: Stored before it is answered

- **WHEN** the server announces the stored "first" before it answers the post
- **THEN** "first" shows once, and once more is never added when the answer arrives

### Requirement: A message that fails to send stays in the log

When a post fails, its message SHALL stay in place, marked as not sent, with the reason, **Retry** and **Discard**; a refusal that names sign-in SHALL also offer **Open Sign-in**. **Retry** SHALL post it again, behind messages already waiting, with the same idempotency key and any upload tokens already obtained. **Discard** SHALL remove it without sending it. A failed message SHALL NOT be put back in the composer or change what the user has typed since.

#### Scenario: Failed post

- **WHEN** the post of "first" fails with "The server could not be reached" while the user has typed "later"
- **THEN** "first" shows as not sent with that reason, Retry and Discard, and the composer reads "later"

#### Scenario: Retry a failed post

- **WHEN** the user chooses Retry on a failed message and the post succeeds
- **THEN** the post carries the same idempotency key as the failed one, and the message shows once as sent

#### Scenario: Discard a failed post

- **WHEN** the user chooses Discard on a failed message
- **THEN** the message leaves the chat log and nothing more is posted
