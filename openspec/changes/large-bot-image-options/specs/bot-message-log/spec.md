## ADDED Requirements

### Requirement: Large images ask before they are sent
An image over 2 MiB added to a bot chat composer SHALL become a pending file that asks what to do with it. It SHALL show its thumbnail, name and size, and offer **Resize to fit**, **Upload original** and a remove control. Each image SHALL be answered on its own. An unanswered image counts toward the four files per message, and the message SHALL NOT be sent, by button or by Enter, until every large image is answered or removed. An image over 50 MiB SHALL be refused with an inline message.

#### Scenario: Image over 2 MiB
- **WHEN** the user pastes a 3 MiB PNG into the composer
- **THEN** it is pending with its size and the choices Resize to fit and Upload original, and Send is disabled

#### Scenario: Image at the limit
- **WHEN** the user adds an image of exactly 2 MiB
- **THEN** it is pending as a thumbnail with no choice to make

#### Scenario: Several images
- **WHEN** the user drops two 3 MiB images and a small image together
- **THEN** all three are pending, and each large image is answered separately

#### Scenario: Remove instead of answering
- **WHEN** the user removes an unanswered image and no other file is unanswered
- **THEN** the image is not sent and Send is available for the rest of the draft

#### Scenario: Enter while unanswered
- **WHEN** the user presses Enter with text in the draft and an unanswered image
- **THEN** nothing is sent and the draft and pending files are unchanged

#### Scenario: Other files continue
- **WHEN** a message already being sent is in progress and the user adds a large image
- **THEN** the send completes with its own files and the large image stays pending and unanswered

### Requirement: A large image can be resized or sent as it is
**Resize to fit** SHALL re-encode the image on the client, with its orientation applied and its aspect ratio and transparency kept, to at most 2 MiB, and make the result the pending file, named with the extension of its actual type. While it runs the image SHALL show progress and accept no second answer. If the image cannot be resized, it SHALL stay unanswered with an error. For an image whose content may be animated, the choice SHALL say that only the first frame is kept. A result for an image that has since been removed SHALL be discarded.

**Upload original** SHALL keep the image's exact bytes. It SHALL be disabled, with the reason shown, for an image over 7 MiB. For an image over 3.5 MiB the choice SHALL say that a Claude bot receives it as a file to open rather than as an inline image.

#### Scenario: Resize to fit
- **WHEN** the user chooses Resize to fit for a 3 MiB photo
- **THEN** its thumbnail stays pending with the new size, at most 2 MiB and with the photo's aspect ratio, and Send is enabled

#### Scenario: Upload original
- **WHEN** the user chooses Upload original for a 3 MiB PNG and sends the message
- **THEN** the message's attachment has the PNG's exact bytes

#### Scenario: Image over 7 MiB
- **WHEN** the user adds a 9 MiB PNG
- **THEN** Upload original is disabled with the reason, and Resize to fit remains available

#### Scenario: Undecodable image
- **WHEN** the user chooses Resize to fit for a 3 MiB PNG that cannot be decoded
- **THEN** it shows an error and stays unanswered, and Upload original and remove are still available

#### Scenario: Removed while resizing
- **WHEN** the user removes an image while it is being resized
- **THEN** the late result is discarded and the image is not attached

### Requirement: Attachments are read one at a time
A bot transcript SHALL read attachment bytes over a server connection one at a time, so large attachments cannot overfill that connection's outbound queue. A failed or abandoned read SHALL NOT hold up the next.

#### Scenario: Four large originals
- **WHEN** a message carries four 7 MiB images and its chat opens
- **THEN** each image is requested only after the previous read ended, all four show, and the connection stays open

#### Scenario: A read fails
- **WHEN** one attachment's read fails
- **THEN** the attachments after it still load

## MODIFIED Requirements

### Requirement: Durable messages and attachments
Messages SHALL have stable IDs, monotonic order, author provenance, timestamps and revisions. Edit/delete/clear SHALL act on communication records, never rewrite diagnostic transcripts or replay prior actions. Running executions SHALL observe these changes through events. Attachments posted by a bot SHALL be captured into bounded server-owned storage and remain readable after execution completion or container replacement. Tool results SHALL return attachment metadata rather than file bytes.

User messages SHALL be able to carry attachments of any file type that an authorized client uploads before posting.

**Upload.**

Each upload carries one file and returns an opaque upload token bound to that bot, the file and the name offered for it. The server SHALL determine the type from the file content alone: PNG, JPEG, GIF and WebP content is an image of that type, MP4 and WebM content is a video of that type, MP3, WAV, Ogg, FLAC and M4A content is audio of the type given in Audio types come from a bounded content check, and any other content is stored as `application/octet-stream`, whatever type or name the client offers. It SHALL refuse an empty upload, an image larger than 7 MiB, any other file larger than 5 MiB, and any upload that would push the bot's attachment storage, staged uploads included, past its bound. Offered names SHALL be treated as display text, never as paths.

**Post.**

A post SHALL reference at most four distinct upload tokens. Its text MAY be empty when it references at least one token. The post SHALL be checked in this order:

1. The idempotency key is checked first. Repeating an earlier post with the same key and content returns that post's message, even if its tokens have since been consumed.
2. The tokens are checked. A token that is unknown, expired, consumed, bound to another bot or repeated in the same post SHALL cause the whole post to be refused, with no message created.
3. The message is persisted, and only then are its tokens consumed. A failed persist SHALL leave the tokens usable.

**Staging and expiry.**

A staged upload SHALL NOT be pruned while its token is valid. Tokens SHALL expire after a bounded staging period. Expired staged uploads SHALL be discarded when the bot's attachments are next uploaded, posted, pruned or loaded. Clearing the chat or deleting the bot SHALL discard all of its staged uploads.

#### Scenario: Screenshot survives recreation
- **WHEN** a posted screenshot's original container file disappears
- **THEN** its durable message attachment remains available to authorized clients

#### Scenario: User posts an image
- **WHEN** an authorized client uploads a PNG and posts a message referencing it
- **THEN** the user message records the attachment with its name, type and size
- **AND** the image is readable through the attachment operation after the bot's container is replaced

#### Scenario: File survives recreation
- **WHEN** a user-posted zip has been delivered to an execution and the bot's container is then replaced
- **THEN** the attachment operation still returns the zip's exact bytes

#### Scenario: User posts a zip
- **WHEN** an authorized client uploads a 3 MiB zip archive named `logs.zip` with a claimed type of `image/png` and posts a message referencing it
- **THEN** the user message records the attachment named `logs.zip` with type `application/octet-stream` and its size
- **AND** the attachment operation returns the archive's exact bytes

#### Scenario: User posts a video
- **WHEN** an authorized client uploads a 3 MiB MP4 named `clip.bin` with a claimed type of `text/plain` and posts a message referencing it
- **THEN** the user message records the attachment named `clip.bin` with type `video/mp4` and its size

#### Scenario: User posts audio
- **WHEN** an authorized client uploads a 4 MiB MP3 named `song.dat` with a claimed type of `application/zip` and posts a message referencing it
- **THEN** the user message records the attachment named `song.dat` with type `audio/mpeg` and its size

#### Scenario: User posts a large original image
- **WHEN** an authorized client uploads a 6 MiB PNG and posts a message referencing it
- **THEN** the user message records the attachment with type `image/png` and its size
- **AND** the attachment operation returns the image's exact bytes

#### Scenario: Unsupported or oversized upload
- **WHEN** a client uploads an empty file, a PNG over 7 MiB, or any other file over 5 MiB
- **THEN** the upload is refused with a validation error and nothing is stored

#### Scenario: Foreign, unknown or repeated token
- **WHEN** a post references a token staged for another bot, an unknown or expired token, or the same token twice
- **THEN** the post is refused, no message is created and the post's other valid tokens remain usable

#### Scenario: Retry after the response is lost
- **WHEN** a post with tokens succeeds and the client retries with the same idempotency key and content
- **THEN** the original message is returned and no second message or execution is created

#### Scenario: Same bytes under two names
- **WHEN** identical image bytes are uploaded twice with different names and both tokens are posted
- **THEN** the message records two attachments, each with its own offered name

#### Scenario: Abandoned upload
- **WHEN** a file is staged and its token expires without being posted
- **THEN** the file is discarded at the bot's next attachment upload, post, prune or load, and no longer counts toward storage

#### Scenario: Clear discards staging
- **WHEN** the chat is cleared while uploads are staged
- **THEN** those staged uploads are discarded and their tokens are refused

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
- **WHEN** the user opens Chat with unread messages, then switches to Configure and back to Chat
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

### Requirement: Message attachments reach the execution
An execution started by a user message with attachments SHALL receive every attachment as a file in its bot container. Image attachments SHALL also reach it as model input in the agent's native image form, not only as text references, except that an image over 3.5 MiB SHALL NOT be sent to Claude Code as an image content block, and reaches it as a file. Other attachments SHALL reach it only as files.

The attachment list SHALL be snapshotted when the execution is dispatched. If any snapshotted attachment can no longer be read when the execution starts, the execution SHALL fail with an explicit reason. It SHALL NOT start without the attachment, and the posted message SHALL remain.

Before the agent starts, the server SHALL write each attachment's exact bytes into the owning bot container. The file name is chosen by the server from the attachment's position and an extension: an image's type, or for any other file the offered name's last extension when it is 1 to 10 ASCII letters or digits, lower-cased, and `bin` otherwise. No other part of the offered name is used. Writes SHALL refuse symlinks and leave no partial file. The execution briefing SHALL list each attachment's name, type, size and container path. The execution's copies SHALL be removed when it ends; the durable attachment remains the record.

Attachments SHALL be delivered only to the execution triggered by that message. Briefings for other executions SHALL keep attachment metadata only.

#### Scenario: Claude Code bot sees a pasted screenshot
- **WHEN** the user sends a screenshot to a Claude Code bot
- **THEN** the triggered execution's first user turn contains the image as an image content block
- **AND** the briefing names the image and its container path

#### Scenario: Claude Code bot receives a large original
- **WHEN** the user sends a 5 MiB PNG to a Claude Code bot
- **THEN** the exact bytes are written into the bot container and the briefing names the image and its container path
- **AND** the first user turn contains no image content block for it, while a 1 MiB image in the same message is sent as one

#### Scenario: Codex bot receives a large original
- **WHEN** the user sends a 5 MiB PNG to a Codex bot
- **THEN** the image is passed to Codex as an image input for the initial prompt

#### Scenario: Codex bot sees an attached image
- **WHEN** the user sends an image to a Codex bot
- **THEN** the image is written into the bot container and passed to Codex as an image input for the initial prompt

#### Scenario: Bot receives a zip
- **WHEN** the user sends `logs.zip` to a Claude Code or Codex bot
- **THEN** the archive's exact bytes are written into the bot container with a `.zip` file name chosen by the server
- **AND** the briefing names `logs.zip`, its type, size and container path
- **AND** the agent receives no image input for it

#### Scenario: Unsafe extension
- **WHEN** the user sends a file named `notes.../../x y`
- **THEN** its container file name uses the `bin` extension and lies directly in the execution's attachment directory

#### Scenario: Copy fails part-way
- **WHEN** a message carries an image and a zip, the image copies into the container and the zip copy fails
- **THEN** the execution fails with a reason saying the attached files could not be copied, does not start the agent, and the execution's attachment directory is removed

#### Scenario: File deleted before start
- **WHEN** a queued message carrying a zip has its attachment removed by clearing the chat before its execution starts
- **THEN** the execution does not run without the file and reports why

#### Scenario: Image deleted before start
- **WHEN** a queued image message's attachment is removed by clearing the chat before its execution starts
- **THEN** the execution does not run without the image and reports why

#### Scenario: Copies are removed
- **WHEN** an execution that received attachments completes, fails or is stopped
- **THEN** its container copies are removed and the message's durable attachments remain readable

#### Scenario: Later execution
- **WHEN** a schedule starts an execution after a message with attachments was posted
- **THEN** its briefing shows the message's attachment count and metadata, and no attachment is attached to its prompt or copied for it
