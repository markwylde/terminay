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


### Requirement: Thread panel

Opening a thread SHALL show a thread panel beside the main stream, or over it where the chat is too narrow for both, with the root message, a divider giving the reply count, the replies oldest first with paginated older replies, and a composer. The panel composer SHALL behave as the main composer does: attachments by button, drop and paste with the same limits, Enter to send, and sending at once as Messages send at once states. A message sent from it SHALL be a reply in that thread. Each thread SHALL keep its own draft text while the bot tab stays open. Pending files SHALL belong to the thread they were added in: switching to another thread or closing the panel SHALL discard that thread's pending files, never carry them into another thread. A reply already sent SHALL be posted into the thread it was sent from, even after the panel closes or shows another thread, and while it is sending or not sent it SHALL show at the end of that thread's panel whenever the panel is open. New, edited and deleted replies and changes to the root SHALL appear in the panel live, without discarding older replies already loaded or moving the reading position. Replies SHALL offer Quote, Edit message and Delete message from their message menu, and Quote SHALL append to the panel's draft. Deleting a root whose thread has replies SHALL be labelled as deleting its replies too. The panel SHALL close with its close button or Escape, and SHALL close when its root is deleted or the chat is cleared. Opening a different thread SHALL replace the panel's contents.

#### Scenario: Reply from the panel
- **WHEN** the thread panel for M is open and the user types "Ship it" and presses Enter
- **THEN** a reply with `threadId` M appears in the panel, the main stream is unchanged except for M's reply bar showing one more reply, and a fresh execution starts

#### Scenario: Bot reply arrives live
- **WHEN** the panel for M is open and the bot posts a reply in M
- **THEN** the reply appears at the end of the panel without reloading

#### Scenario: Reply deleted elsewhere
- **WHEN** the panel for M shows older replies loaded with "Load older replies" and a reply is deleted on another device
- **THEN** only that reply disappears, the older replies stay loaded, and the divider shows the new count

#### Scenario: Root edited elsewhere
- **WHEN** the panel for M is open and M is edited on another device
- **THEN** the panel's root shows the edited text

#### Scenario: Reply start failure
- **WHEN** a reply sent from the panel fails to start an execution
- **THEN** its failure with Retry and Dismiss appears in the panel, not in the main stream

#### Scenario: Separate drafts
- **WHEN** the user types "draft A" in thread M's composer, opens thread N, and returns to M
- **THEN** M's composer holds "draft A" and N's composer was empty

#### Scenario: Switching threads drops pending files
- **WHEN** an image is pending in thread M's composer and the user opens thread N
- **THEN** N's composer has no pending files, and returning to M shows its draft text without the image

#### Scenario: Chat cleared while open
- **WHEN** the panel for M is open and the chat is cleared
- **THEN** the panel closes

#### Scenario: Root deleted while open
- **WHEN** the panel for M is open and M is deleted on another device
- **THEN** the panel closes and the main stream no longer shows M

#### Scenario: Close with Escape
- **WHEN** focus is in the thread panel and no menu or dialog is open and the user presses Escape
- **THEN** the panel closes

#### Scenario: Narrow chat
- **WHEN** the chat is narrower than the layout needs for both and the user opens a thread
- **THEN** the panel covers the main stream, and closing it returns to the main stream at the same scroll position

#### Scenario: A failed reply waits in its thread
- **WHEN** a reply sent from M's panel is still sending when the user closes the panel, and its post then fails
- **THEN** reopening M's panel shows the reply as not sent, with Retry and Discard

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

When a post is answered, its sending message SHALL be replaced by the stored message. The chat SHALL never show one message both as sending and as stored, including when the server announces the stored message before it answers the post. A user message a banner action posted SHALL never be taken for a sent message's stored copy.

#### Scenario: Stored before it is answered

- **WHEN** the server announces the stored "first" before it answers the post
- **THEN** "first" shows once, and no second copy is added when the answer arrives

### Requirement: A message that fails to send stays in the log

A post that fails SHALL leave its message in place, marked as not sent, with the reason, **Retry** and **Discard**, even if a stored copy may have been seen; a refusal naming sign-in SHALL also offer **Open Sign-in**. **Retry** SHALL post it again behind messages already waiting, with the same idempotency key and upload tokens. **Discard** SHALL remove it unsent. A failed message SHALL NOT be put back in the composer. It SHALL stay in the bot's chat while the bot's tab shows Configure and return with Chat.

#### Scenario: Failed post

- **WHEN** the post of "first" fails with "The server could not be reached" while the user has typed "later"
- **THEN** "first" shows as not sent with that reason, Retry and Discard, and the composer reads "later"

#### Scenario: Retry a failed post

- **WHEN** the user chooses Retry on a failed message and the post succeeds
- **THEN** the post carries the same idempotency key as the failed one, and the message shows once as sent

#### Scenario: Discard a failed post

- **WHEN** the user chooses Discard on a failed message
- **THEN** the message leaves the chat log and nothing more is posted

#### Scenario: A failure does not hold up later messages
- **WHEN** the user sends "first" and "second", and the post of "first" fails
- **THEN** "second" is still posted, and "first" stays as not sent with Retry

#### Scenario: Retry waits its turn
- **WHEN** "second" is waiting behind a slow post and the user retries the failed "first"
- **THEN** "first" is posted after "second"

#### Scenario: Retry with files
- **WHEN** a message with an image fails after the image was uploaded, and the user chooses Retry
- **THEN** the post reuses the image's upload token and does not upload it again
- **AND** if the server answers that the staged upload is no longer available, the message stays not sent, and the next Retry uploads the image again under a new idempotency key

#### Scenario: A refusal that names sign-in
- **WHEN** the post of a message is refused because the bot is not signed in
- **THEN** the message shows as not sent with Open Sign-in beside Retry and Discard

#### Scenario: Configure and back
- **WHEN** "first" is not sent and the user opens Configure, then Chat
- **THEN** "first" still shows as not sent with Retry and Discard

#### Scenario: Sending only files
- **WHEN** the draft is empty, an image is pending, the server is slow, and the user presses Enter
- **THEN** the composer has no pending files at once, and the message shows as sending with the image

### Requirement: Accepted posts keep the composer's sign-in notice

When a post is stored but its reply cannot start because the bot is not signed in, the composer it was sent from SHALL show the reason with **Open Sign-in**. The notice SHALL clear when that composer sends again. It SHALL NOT be shown as a failed message.

#### Scenario: Message to a bot that is not signed in
- **WHEN** the user sends "hello" to a bot that has no sign-in, and the server stores the message but cannot start its reply
- **THEN** "hello" shows as sent, and the composer shows the reason with Open Sign-in

### Requirement: Unsent messages follow the log

When the chat is cleared, every message that is waiting or not sent SHALL be discarded, and one being posted SHALL be discarded once it is answered or fails. When a thread's root is deleted, the same SHALL happen to that thread's replies. A message sent after the clear or deletion SHALL be kept.

#### Scenario: Clear chat with a failed message
- **WHEN** "first" is not sent and the chat is cleared
- **THEN** "first" is gone and nothing more is posted

#### Scenario: Root deleted with a waiting reply
- **WHEN** a reply to M is waiting behind a slow post and M is deleted
- **THEN** the reply is discarded and never posted

#### Scenario: Sending right after a clear
- **WHEN** the user clears the chat and at once sends "hi"
- **THEN** "hi" shows as sending and is posted
