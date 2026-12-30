# bot-message-log Specification

## Purpose

Define durable bot communication, independent executions, bounded runtime tools, coordination, and attachments.

## Requirements

### Requirement: Independent communication and executions
A bot SHALL own a durable message log independent of execution diagnostics. Each accepted user message SHALL create a fresh provider execution, linked to its triggering message. User messages SHALL persist before dispatch and remain visible if execution fails. Agent output SHALL appear only in execution diagnostics; user-facing replies SHALL require an explicit scoped chat post. Agent posts SHALL NOT trigger new executions automatically.

#### Scenario: Two messages
- **WHEN** two user messages arrive while the first execution is running
- **THEN** each has a different execution ID and the second can coordinate before the first completes

#### Scenario: Silent execution
- **WHEN** an execution writes stdout or a provider final answer without posting a message
- **THEN** that output remains in execution details and does not become a chat reply, and a chat-triggered execution is asked once whether the user expects a reply

### Requirement: Bounded context and paginated tools

Execution briefings SHALL contain bot instructions, trigger identity/content, bounded recent message excerpts, message counts, the number of other active executions (running or waiting on the user) with bounded summaries of them, the number of queued executions, and the bot's recent failures. MCP list/search tools SHALL default to 10 items, cap at 25 items and 8 KiB of response data, and return opaque scope-bound cursors and explicit truncation. A page of a bot, trigger, execution or inbox list, another bot's included, that has rows left SHALL hold at least one item: a row too large for a page SHALL appear as its ID and size in bytes, marked as omitted, and the cursor SHALL continue after it. Message bodies, execution transcripts and attachments SHALL NOT be expanded by list tools. Detail reads SHALL support bounded continuation. Snapshot pagination SHALL not duplicate records when new messages arrive.

A briefing's context data SHALL be at most 12 KiB of JSON. Its recent messages SHALL be up to the 8 newest top-level messages, each with its author and creation time. A user-authored message SHALL carry an excerpt of up to 1 KiB and a bot post an excerpt of up to 256 bytes, both cut on UTF-8 boundaries, and each excerpt SHALL give the message's full size. The briefing SHALL give the server's current time and these counts of the bot's messages, leaving action entries out: the total, how many were posted in the last hour, and how many in the last day. It SHALL say how many recent messages it shows out of how many top-level messages there are.

A briefing SHALL close by telling the agent not to infer completion from an old execution or replay old actions from message history, and that before acting or asking the user anything it must check whether the chat already covers it, because earlier messages may hold rules that still apply, and asking something the chat already answers is a failure. A briefing SHALL NOT tell the agent to avoid reading older context.

What a session starts with about its chat and memory SHALL be bounded by the 12 KiB briefing context, the 16 KiB of pinned memories and the memory index's 200 lines or 25 KB.

#### Scenario: Large history
- **WHEN** an execution starts with thousands of messages and long bodies
- **THEN** it receives a bounded briefing and uses cursors or explicit detail reads for more context

#### Scenario: Cursor misuse
- **WHEN** a cursor is invalid or belongs to another bot, query, revision or snapshot
- **THEN** the request is refused without revealing that other scope

#### Scenario: Other executions are running
- **WHEN** an execution starts while one other execution of the same bot is running
- **THEN** its briefing states that one other execution is active, summarises it, and asks the agent to decide whether to stop it, steer it, replace it or leave it running

#### Scenario: Queued work is not counted as active
- **WHEN** an execution starts while two executions are running, one is revoked and ending, and six are queued
- **THEN** its briefing reports two active executions, summarises only those two, and reports six queued executions

#### Scenario: A long user message is not cut short
- **WHEN** an execution starts after the user posted a 700-byte message whose last words state a rule, followed by three bot posts
- **THEN** the briefing's excerpt of that user message holds all 700 bytes, and each bot post's excerpt is at most 256 bytes

#### Scenario: Counts and coverage
- **WHEN** an execution starts for a bot with 162 top-level messages, 12 of them from the last hour and 40 from the last day, and 300 action entries
- **THEN** the briefing gives a total of 162, 12 in the last hour and 40 in the last day, gives the current server time, and says it shows 8 of 162 messages

#### Scenario: Closing guidance
- **WHEN** any execution's briefing is built
- **THEN** it ends by saying to check whether the chat already covers something before acting or asking the user, that asking something the chat already answers is a failure, and it does not say to fetch older context only when needed

#### Scenario: One row is larger than a page
- **WHEN** such a list reaches a row that cannot fit a page
- **THEN** the page names it as omitted and the rows after it are still returned

### Requirement: Incremental events
Bots SHALL expose a durable monotonic event cursor for message, execution, trigger configuration and coordination changes. Events SHALL be bounded summaries with IDs and revisions, not complete bodies or tool output. Reads SHALL return only events after the supplied cursor, with pagination and optional finite waiting. Expired cursors SHALL report a gap and a resynchronization path. Agent/tool clients SHALL request events on demand without a polling loop or unbounded subscription payload.

#### Scenario: Read changes
- **WHEN** an execution requests events after its last cursor
- **THEN** it receives only bounded subsequent changes and a continuation cursor

### Requirement: Scoped runtime MCP
Runtime tools SHALL be bound to a live server-authenticated bot and execution. They SHALL offer message list/search/get/post, editing the calling bot's own messages (see bot-live-messages), execution list/get/post/stop/replace, a read of an execution's runner output and recent activity, incremental events, management of the calling bot's triggers, management of the calling bot's banner (see bot-banner), and management of the workflows the calling bot owns (see bot-workflows). They SHALL grant no project, terminal or host path authority, and no authority over another bot except the read-only inspection that the bot-inspection contract permits, posts in another bot's channel under Posting in another bot's channel, and a mention execution's one-thread grant under the bot-mentions contract. Request/response sizes, waits and execution concurrency SHALL be bounded. Revoked or terminal executions SHALL not post or mutate state. Retry-safe mutations SHALL accept idempotency keys.

#### Scenario: Execution revoked
- **WHEN** a stopped execution retries a chat post
- **THEN** it is refused and no late user-facing success message appears

#### Scenario: Shell after revocation
- **WHEN** a replaced or stopped execution runs a shell command or desktop tool before its process group has ended
- **THEN** the command or tool is refused because the execution capability is no longer live

#### Scenario: Banner tools are offered
- **WHEN** a live execution lists its runtime tools
- **THEN** `banner_get`, `banner_set`, `banner_data` and `banner_clear` are among them, bound to its own bot

### Requirement: Scoped trigger management

A live execution SHALL be able to list/search, read, create, update, delete, enable/disable, preview, test, run, reset and retry its own bot's triggers, and read their observation memory, through runtime tools. The server SHALL derive bot ownership from the execution capability. Each trigger SHALL have its own revision, which advances when its definition or blocker changes and with every trigger tool write to it that is accepted, including run, reset and retry. A refused request SHALL NOT advance it. Schedule evaluation, missed-firing counts, firing and execution status, and changes to other triggers or bots SHALL NOT advance it. Lists, reads and successful writes SHALL return it with the trigger. A write to an existing trigger SHALL require the revision the execution observed for that trigger, and a stale or repeated request SHALL be refused before changing state, cancelling pending work or launching work. Creation SHALL require no revision. Creating a trigger whose name, ignoring surrounding whitespace, another of the bot's triggers has SHALL be refused as a conflict that gives that trigger's ID, including when both are created at the same moment. The existing trigger service SHALL enforce schedule/event validation, time zone, minimum interval, trigger count and pending-firing cancellation. Run now SHALL start an independent execution.

Lists SHALL return bounded metadata without prompts, with scope/filter/revision-bound continuation and change-event cursors. Prompt detail SHALL use explicit bounded UTF-8-safe slices, with continuation invalidated by content changes. A trigger in a list, read or write answer SHALL be a summary of at most 4 KiB of JSON, so that every answer about a stored trigger, including the firing a run returns, fits the response budget however long its condition. Any text of the summary other than the name that is over 1 KiB, and further any over a smaller limit while the summary is over its size, SHALL be cut on a UTF-8 boundary and give its full size in bytes beside it. Headers over the limit SHALL be left out with their size given. `triggers_get` SHALL take a `part` of `prompt` (the default), `condition`, `gate` or `status` (health and blocker, as JSON) and return that part in the same slices: the condition as its JSON, a gate the trigger does not have as empty text, and any other value refused. A cursor SHALL continue only the part that issued it, and a change to the trigger's definition, including to text a summary cuts, SHALL invalidate it. The descriptions of `triggers_list`, `triggers_get` and `triggers_update` SHALL say that cut text and left-out headers are read in full before they are repeated in a draft.

Trigger configuration changes SHALL emit bounded incremental events without prompt bodies, including changes made through the UI.

#### Scenario: Bot creates and changes a schedule
- **WHEN** a live bot execution creates a valid trigger and later reads and updates it with that trigger's current revision
- **THEN** the same persisted trigger appears in Configure, and the scheduler follows the revised definition

#### Scenario: Stale creation or Run now retry
- **WHEN** an execution repeats a `triggers_create` request while the trigger it made still has that name, or repeats a `triggers_run` request that already succeeded
- **THEN** it fails with a conflict and creates no duplicate trigger or execution

#### Scenario: Trigger ownership and revocation
- **WHEN** an execution targets another bot's trigger or uses a revoked capability
- **THEN** the request is refused without changing either bot

#### Scenario: Large prompt and configuration changes
- **WHEN** an execution reads a trigger with a large prompt or follows a cursor after its configuration changes
- **THEN** prompt reads stay within the response budget, and stale continuation requires a fresh read

#### Scenario: Repeated creation
- **WHEN** an execution sends the same `triggers_create` request twice, one after the other or together
- **THEN** one trigger is created, and the other request fails with a conflict that gives its ID

#### Scenario: Two different creations
- **WHEN** an execution creates two triggers with different names in one turn
- **THEN** both are created

#### Scenario: Name free again
- **WHEN** an execution creates a trigger with a name whose earlier trigger was renamed or deleted
- **THEN** the trigger is created

#### Scenario: Several triggers share the name
- **WHEN** the user made two triggers with one name in Configure and an execution creates a third with it
- **THEN** the request fails with a conflict that gives the lowest of their IDs

#### Scenario: Repeated write
- **WHEN** a request to update, enable, disable, delete, run, reset or retry a trigger is repeated with the same revision after it succeeded, even if the first changed nothing
- **THEN** it is refused, nothing changes and no execution starts

#### Scenario: Test, memory, reset and retry
- **WHEN** an execution tests a condition, reads a trigger's memory, resets it with confirmation, or retries it with its current revision
- **THEN** the trigger service carries out the request and the result says what happened

#### Scenario: Large test result or memory
- **WHEN** a source test or a page of observation memory is larger than the response budget
- **THEN** the result is cut to fit, says it is truncated or where to continue, and is not refused

#### Scenario: Refused run, reset or retry
- **WHEN** a run is refused because its source is already running, a reset because it was not confirmed, or a run because the bot is disabled
- **THEN** the trigger's revision, pending work and observation memory are unchanged

#### Scenario: Other work between read and write
- **WHEN** an execution reads a trigger, then that trigger is evaluated, fires and finishes, and another trigger and another bot's trigger change, and the execution updates it with the revision it read
- **THEN** the update succeeds

#### Scenario: User edits between read and write
- **WHEN** an execution reads a trigger, the user changes its prompt in Configure, and the execution updates or deletes it with the revision it read
- **THEN** the request fails with a conflict, and the user's change and its pending firings stay

#### Scenario: Large command
- **WHEN** one of a bot's triggers has a command of 32 KiB and the execution lists and reads its triggers
- **THEN** every trigger is listed, the command is shown cut with its full size, and reading the condition part slice by slice returns the whole condition

#### Scenario: Large gate and headers
- **WHEN** a trigger has a gate and headers too long to show
- **THEN** its summary gives their sizes, and the gate and condition parts return them whole

#### Scenario: Writing a large trigger
- **WHEN** an execution creates, updates, enables or runs a trigger with a command of 32 KiB
- **THEN** the change is made and the answer says so within the response budget

#### Scenario: Cut condition written back
- **WHEN** an execution sends a summary's cut condition as a draft
- **THEN** it is refused because of the size field, and nothing is stored

### Requirement: Corrections and replacement
A new execution SHALL be able to inspect other active executions, deliver a durable bounded inbox message or replace older work. Inbox delivery SHALL distinguish accepted from consumed. Replacement SHALL check an expected target revision, record supersession, revoke old mutation authority, including its shell and desktop gate, and await process cleanup. A target already completed SHALL be reported explicitly. External effects already performed SHALL not be represented as undone.

#### Scenario: Correct destination
- **WHEN** a new execution interprets “BBC Sports instead” as a correction to an active BBC News execution
- **THEN** it can stop/supersede that execution and post the corrected result without a late post from the old execution

### Requirement: Shared resources and admission

Fresh message executions SHALL not wait behind a single per-bot conversation turn. Normal concurrency SHALL be bounded with reserved coordination capacity. Every live execution other than a remember execution SHALL be able to use the shared shell and desktop at the same time as the bot's other live executions; the server SHALL NOT grant exclusive ownership of either. A remember execution SHALL have no shell or desktop access (see terminay-bots, Remember executions stay in the background). Executions SHALL coordinate overlapping work through the runtime coordination tools. The execution briefing SHALL tell the agent that the desktop and browser are shared, that it must not drive them while another active execution is using them, and that it should re-check active executions with the runtime tools before taking the desktop, because the briefing is a startup snapshot. Two executions that start together MAY still race; the server SHALL NOT resolve that race with an exclusive lease. Process groups and credentials SHALL remain execution-scoped; sibling executions share the bot container and are not security-isolated from one another.

#### Scenario: Busy desktop
- **WHEN** an execution is using the desktop and a correction arrives
- **THEN** the correction execution can inspect it and stop, message or replace it, and has shell and desktop access of its own

#### Scenario: Desktop tools through the shell prefix
- **WHEN** an agent launches the desktop or browser MCP server through the bot's shell prefix and calls a tool while its execution is live
- **THEN** the call reaches the desktop, the server it wraps does not inherit the runtime token, and the same call is refused once the execution is revoked

#### Scenario: Briefing warns about the shared desktop
- **WHEN** an execution starts while another execution is active
- **THEN** its briefing warns not to drive the desktop or browser while another active execution uses them and to re-check active executions before doing so

#### Scenario: A refused command does not break later commands
- **WHEN** an execution's shell command is refused and the execution then runs further commands while its capability is live
- **THEN** those later commands run, and none fails because an earlier command stripped its runtime token

#### Scenario: Remember execution cannot use the shell
- **WHEN** a request to run a shell command or desktop tool is made with a remember execution's identity
- **THEN** it is refused, because a remember execution holds no shell or desktop capability

### Requirement: Durable messages and attachments
Messages SHALL have stable IDs, monotonic order, author provenance, timestamps and revisions. A bot-authored message SHALL record which bot posted it when that is not the log's own bot. Edit/delete/clear SHALL act on communication records, never rewrite diagnostic transcripts or replay prior actions. Running executions SHALL observe these changes through events. Attachments posted by a bot SHALL be captured into bounded server-owned storage and remain readable after execution completion or container replacement. Tool results SHALL return attachment metadata rather than file bytes.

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

### Requirement: Briefings report recent failures

A briefing SHALL list up to 5 of the bot's executions, other than remember executions, that ended as failed or timed out in the last 24 hours. Remember executions SHALL NOT take any of those 5 places, however many of them failed or timed out. Each entry SHALL give the execution's compact origin and its failure reason cut to 256 bytes. When the execution had a startup failure, the entry SHALL also give its stage, whether it was temporary, and how many attempts were made. When the execution reported an outcome, the entry SHALL give its disposition. The briefing SHALL also list up to 5 of the bot's triggers whose condition health is failed or blocked, or that are waiting for the user. Each such trigger SHALL have its health error or blocker reason cut to 256 bytes. The briefing SHALL tell the agent that a temporary startup failure is usually outside its control and needs no action unless it keeps recurring.

#### Scenario: Briefing after failures
- **WHEN** a chat execution starts an hour after a trigger execution failed and while that trigger's condition check is failing
- **THEN** its briefing lists the failed execution with its reason and the trigger with its health error

#### Scenario: Briefing after an overloaded host
- **WHEN** an execution starts after a trigger execution failed four temporary startup attempts at the adapter check
- **THEN** its briefing lists that execution as a temporary startup failure at the adapter check with four attempts

#### Scenario: Briefing while a trigger waits for the user
- **WHEN** an execution starts while one of the bot's triggers is waiting for the user
- **THEN** its briefing lists that trigger with its blocker reason

#### Scenario: Failed remember pass is not a recent failure
- **WHEN** an execution starts ten minutes after a remember execution of the same bot timed out
- **THEN** its briefing's recent failures do not list the remember execution

#### Scenario: Failed remember passes do not crowd out failures
- **WHEN** six executions failed and six newer remember executions of the same bot then failed or timed out
- **THEN** the next briefing's recent failures list the five latest of the first six

### Requirement: Briefings trim in a fixed order

When a briefing exceeds its budget, it SHALL drop entries in this order until it fits: the thread's latest replies, then the root excerpt cut to 256 bytes, then the oldest recent messages until 4 remain, then user-message excerpts cut to 256 bytes, oldest first, then the oldest recent messages until 1 remains, then unhealthy triggers, then waiting triggers, then failed executions, then other active executions. Trigger identity and content, the thread's root ID, the message counts and the statement of how many messages are shown SHALL always be kept, and that statement SHALL count the messages that remain.

#### Scenario: Worst-case failure text
- **WHEN** ten failed executions and ten failing triggers all have 1 KiB reasons of multibyte and JSON-escaped characters
- **THEN** the briefing stays within its budget and lists at most five of each, cut on UTF-8 boundaries

#### Scenario: Thread context trims first
- **WHEN** a reply execution starts in a thread whose latest replies and root are long, with ten long recent messages
- **THEN** the briefing drops the thread's latest replies and cuts the root excerpt before dropping any recent message, and keeps the root ID

#### Scenario: Older messages go before user excerpts are cut
- **WHEN** a briefing is over budget with 8 recent user messages of 1 KiB each and no thread
- **THEN** it drops the oldest recent messages until 4 remain before cutting any user excerpt to 256 bytes, and states how many messages it still shows

### Requirement: Execution failure details
Execution list results SHALL carry a compact origin: its kind, any trigger ID and name, and for a failure origin the number of failures. They SHALL also carry the failure reason cut to 256 bytes, the structured failure cause, and the startup failure's stage, temporary flag and attempt count when there is one. A single execution read SHALL add the reason cut to 1 KiB, the reported outcome with its reason and action, and for a failure origin its listed failures, all within the 8 KiB response budget.

#### Scenario: Failure origin detail
- **WHEN** an execution reads a failure execution that lists 20 failures with 1 KiB reasons
- **THEN** the response stays within 8 KiB and says how many failures were left out

#### Scenario: Startup failure detail
- **WHEN** an execution reads a sibling that failed three temporary startup attempts at the relay stage
- **THEN** the result names the relay stage, marks it temporary and gives three attempts

### Requirement: Runner output read
The runner output read SHALL accept any execution of the calling bot that has started, whether running, waiting on the user or ended. It SHALL return the stored, already-redacted runner output in slices of at most 6 KiB of text. Without a cursor it SHALL return the last slice, and its cursor SHALL continue towards earlier output. For an execution that has not ended it SHALL return only the latest slice, with no cursor, and SHALL refuse a supplied cursor as a conflict. It SHALL also return the time of the last recorded activity and the kind and status of at most the 10 latest activity entries, holding no title, command, plan text, tool input, tool output or message text. The whole response SHALL stay within the runtime response limit.

#### Scenario: Reading why an execution failed
- **WHEN** an execution reads the summary and then the runner output of a sibling execution that failed with `spawn EAGAIN`
- **THEN** the summary includes the failure reason, and the output read returns the end of the output, including the `EAGAIN` error, with a cursor for earlier output

#### Scenario: Running execution's output
- **WHEN** an execution asks for the runner output of an execution that is still running
- **THEN** it receives the latest redacted slice with no cursor, the time of the last activity, and the kind and status of the latest activity, without titles, commands, plan text, tool input, tool output or message text

#### Scenario: Cursor on a running execution

- **WHEN** an execution passes a cursor when reading a running execution's output
- **THEN** the request is refused as a conflict that tells it to read again without a cursor

#### Scenario: Another bot's output
- **WHEN** an execution asks for the runner output of an execution that belongs to another bot
- **THEN** the request is refused without revealing whether that execution exists

### Requirement: Bot posts raise a notification

A bot's own post to its message log SHALL raise a notification for that bot on its server. A user's post SHALL NOT raise one. A bot SHALL hold at most one notification, covering every bot post after its acknowledged sequence. A further post SHALL update that notification in place and SHALL NOT add a second one.

#### Scenario: A bot posts once

- **WHEN** the bot Bird posts `Build is green` and nobody views Bird's Chat
- **THEN** one notification for Bird is held

#### Scenario: A bot posts three times

- **WHEN** Bird posts three messages before anyone views its Chat
- **THEN** Bird holds one notification covering three posts

#### Scenario: A user post

- **WHEN** a user posts a message to Bird
- **THEN** no notification is raised for that post

### Requirement: Bot notification content

A bot notification SHALL carry the bot's identity, the number of its unacknowledged posts, a plain-text excerpt of the latest of them of at most 280 characters, and the time that post was made. A post with attachments and no text SHALL have an excerpt saying the bot sent an image when every attachment is an image, a video when every attachment is a video, an audio file when every attachment is audio, and a file otherwise. Editing an unacknowledged post SHALL update the notification to reflect the latest remaining one.

#### Scenario: Content of one post

- **WHEN** Bird posts `Build is green`
- **THEN** its notification has an unread count of 1, the excerpt `Build is green`, and the post's time

#### Scenario: An image without text

- **WHEN** Bird posts a screenshot with no text
- **THEN** its notification's excerpt says that Bird sent an image

#### Scenario: A video without text

- **WHEN** Bird posts an MP4 with no text
- **THEN** its notification's excerpt says that Bird sent a video

#### Scenario: Audio without text

- **WHEN** Bird posts two MP3s with no text
- **THEN** its notification's excerpt says that Bird sent an audio file

#### Scenario: A file without text

- **WHEN** Bird posts a zip and an image with no text
- **THEN** its notification's excerpt says that Bird sent a file

#### Scenario: Latest post edited

- **WHEN** Bird's latest unacknowledged post is edited to `Build is red`
- **THEN** the notification's excerpt reads `Build is red` and its count is unchanged

### Requirement: Bot notification settle

A bot notification SHALL be published only after the settle period that applies to every notification, counted from the first unacknowledged post. One acknowledged while pending SHALL NEVER be shown to anyone. A post that updates a published notification SHALL NOT withdraw it or restart the settle period.

#### Scenario: Viewed within the settle period

- **WHEN** Bird posts while a user is already viewing Bird's Chat in a visible window
- **THEN** the post is acknowledged before the settle period ends and no client is ever shown a notification for it

#### Scenario: Update while published

- **WHEN** Bird's notification is published and Bird posts again
- **THEN** the published notification changes in place to a count of 2 and never disappears

### Requirement: Acknowledging bot posts

The server SHALL store one acknowledged sequence per bot, shared by every client. It SHALL only advance. An acknowledgement SHALL name the latest sequence its client observed, and the server SHALL advance to that sequence and no further. Bot posts after it SHALL remain unacknowledged. The bot's notification SHALL be removed for every client when no unacknowledged bot post remains. Acknowledgement SHALL require bot authority. It SHALL NOT change any device's read position or unread divider.

#### Scenario: A post races an acknowledgement

- **WHEN** a client acknowledges Bird through sequence 7 while Bird's post at sequence 8 is already stored
- **THEN** the acknowledged sequence becomes 7 and Bird's notification remains, covering one post

#### Scenario: A stale acknowledgement

- **WHEN** Bird's acknowledged sequence is 9 and a slower device acknowledges through 7
- **THEN** the acknowledged sequence stays 9

#### Scenario: Divider unaffected

- **WHEN** Bird's notification is dismissed from the Notifications list without opening Bird
- **THEN** the next time this device opens Bird's Chat, the unread divider still marks where Bird's new posts begin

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

### Requirement: Removing bot notifications

When every unacknowledged bot post is removed, or the chat is cleared, the bot's notification SHALL be removed. Deleting the bot SHALL remove its notification. A bot post after a clear SHALL raise a notification again.

#### Scenario: Latest post deleted

- **WHEN** Bird's notification covers two posts and the later one is deleted
- **THEN** the notification shows an unread count of 1 and the excerpt of the earlier post

#### Scenario: Only post deleted

- **WHEN** Bird's notification covers one post and that post is deleted
- **THEN** the notification is removed for every client

#### Scenario: Chat cleared, then a post

- **WHEN** Bird's chat is cleared while its notification is published, and Bird posts again
- **THEN** the notification is removed by the clear, and the new post raises a new one

#### Scenario: Bot deleted

- **WHEN** Bird is deleted while its notification is published
- **THEN** the notification is removed for every client

### Requirement: Bot acknowledgement survives restart

The acknowledged sequence SHALL be persisted with the bot's message log. After a server restart, a bot with unacknowledged posts SHALL hold its notification again, and a bot whose posts were all acknowledged SHALL NOT. A bot with no stored acknowledged sequence SHALL be treated as having acknowledged every existing message.

#### Scenario: Server restart

- **WHEN** the server restarts while Bird has unacknowledged posts
- **THEN** Bird's notification is held again after the restart, without Bird posting

#### Scenario: Restart after acknowledgement

- **WHEN** a user opens Bird's Chat and the server then restarts
- **THEN** no notification for Bird is held after the restart

#### Scenario: Existing history

- **WHEN** a server whose bots have message history but no stored acknowledged sequence starts
- **THEN** no bot notification is raised for that history

### Requirement: Bot notifications stay behind bot authority

A bot notification SHALL be visible only to clients that hold bot authority on its server. This SHALL include its publication, its changes, and its removal. A client without that authority, including one bound to a project, a session, or a capability, SHALL receive no record or event for it in a snapshot, a replay, or live delivery. Dismissing it SHALL require that authority. It SHALL NEVER be sent in a push banner or count toward one.

#### Scenario: Project-scoped client

- **WHEN** Bird's notification is published and later removed while a client bound to project "web" is attached
- **THEN** that client receives no record and no event of Bird's notification, live or in replay

#### Scenario: Read-only client

- **WHEN** a client attached with read scope only reads the notification snapshot
- **THEN** it receives no record of Bird's notification

#### Scenario: Dismissal without authority

- **WHEN** a client without bot authority asks to dismiss Bird's notification
- **THEN** it is refused and the notification remains

#### Scenario: Paired phone push

- **WHEN** Bird's notification is published while a paired phone is enrolled for push
- **THEN** no push banner names Bird or carries its excerpt, and the pushed count does not include it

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

### Requirement: Bots attach files to their posts
`chat_post` SHALL accept up to four attachments, each a regular file under `/tmp` or `/home/bot` in the bot's own running container. The type SHALL come from the file's content alone. An image SHALL be at most 2 MiB and any other file at most 5 MiB. The `chat_post` description and the execution briefing SHALL state that bots can attach files, videos and audio, that video and audio play inline in Chat, and these limits.

#### Scenario: Bot posts an MP4
- **WHEN** a bot calls `chat_post` with an 833 KB MP4 at `/home/bot/out/clip.mp4`
- **THEN** the message records the attachment with type `video/mp4` and its size
- **AND** the tool result returns attachment metadata and no file bytes

#### Scenario: Bot posts a WAV
- **WHEN** a bot calls `chat_post` with a 2 MiB WAV at `/tmp/take.wav`
- **THEN** the message records the attachment with type `audio/wav` and its size, and Chat shows it as an audio player

#### Scenario: Bot posts another file type
- **WHEN** a bot calls `chat_post` with a 3 MiB zip
- **THEN** the message records it with type `application/octet-stream` and Chat shows it as a file chip

### Requirement: Bot attachment refusals state the limit
A size refusal SHALL name the file and state its size, its type and the limit that applied. An empty file SHALL be refused by name. Path, symlink, missing-file, container and storage refusals SHALL state that cause and SHALL NOT report facts about a file the server did not safely open. Any refused attachment SHALL refuse the whole post with no message created.

#### Scenario: One bad attachment among good ones
- **WHEN** a bot posts a valid PNG and an empty file together
- **THEN** the post is refused naming the empty file, and no message is created

#### Scenario: Oversized video
- **WHEN** a bot attaches a 6.1 MiB MP4 named `video.mp4`
- **THEN** the post is refused with an error stating that `video.mp4` is 6.1 MiB, its type is `video/mp4`, and non-image attachments are limited to 5 MiB

#### Scenario: Large animated GIF
- **WHEN** a bot attaches a 3 MiB GIF
- **THEN** the post is refused with an error stating its size, its type and the 2 MiB image limit, and suggesting MP4 or WebM

### Requirement: Bot attachment reads stay inside the container
The server SHALL read a bot attachment only from that bot's own running container, without following a symlink at any path component. It SHALL refuse a directory, device, pipe, socket or path outside `/tmp` and `/home/bot`.

#### Scenario: Symlink or special file
- **WHEN** a bot attaches a symlink, a path through a symlinked directory, a directory or a pipe
- **THEN** the post is refused and nothing outside the regular file is read

### Requirement: Video types come from a bounded content check
The type SHALL be decided from at most the first 64 bytes of content, so a file gets the same type whether it is accepted or refused for size. Truncated or malformed content SHALL be `application/octet-stream`. A recognised type SHALL NOT imply the content is playable.

#### Scenario: Recognised MP4 brand
- **WHEN** content starts with an `ftyp` box whose major brand is `isom`, `iso2` to `iso6`, `mp41`, `mp42`, `avc1` or `M4V `
- **THEN** its type is `video/mp4`

#### Scenario: Recognised WebM header
- **WHEN** content starts with an EBML header whose DocType, within the first 64 bytes, is `webm`
- **THEN** its type is `video/webm`

#### Scenario: Similar containers stay opaque
- **WHEN** a file is HEIC, AVIF or Matroska, or has a truncated video header
- **THEN** its type is `application/octet-stream` and it shows as a file chip

#### Scenario: Oversized file keeps its type
- **WHEN** a 6 MiB WebM is refused
- **THEN** the refusal reports `video/webm`, the type the same content would receive at an allowed size

### Requirement: Inline video attachments
Chat SHALL render an attachment whose server-derived type is `video/mp4` or `video/webm` as an inline player with controls, looping, muted and inline playback, and SHALL NOT autoplay it. The player SHALL show the whole video at its own aspect ratio, no wider than the message and no taller than 70% of the window height. The message SHALL keep a download action for the video. The workspace SHALL load media only from its own origin and from `blob:` URLs.

#### Scenario: Video plays in Chat
- **WHEN** a bot posts a WebM
- **THEN** its message shows a player with controls that is looped, muted and inline, and does not start on its own
- **AND** the message offers a download of the video's exact bytes

#### Scenario: Tall video is shown whole
- **WHEN** a bot posts a video that is twice as tall as it is wide
- **THEN** its player has that same shape and no part of the picture is cut off

#### Scenario: Misnamed file is not played
- **WHEN** a message carries a text file named `clip.mp4`
- **THEN** it shows as a file chip and no player is created

### Requirement: Video attachments load on demand
The player SHALL load the attachment's bytes through the authorized attachment operation only when it nears the viewport. A paused player far from the viewport SHALL release its loaded bytes and load them again when it returns. A load that finishes after the player is gone SHALL be discarded. If the video cannot be loaded or decoded, the message SHALL show its download action without a broken player.

#### Scenario: Video scrolled far away
- **WHEN** a paused video that has loaded is scrolled far from the viewport
- **THEN** its loaded bytes are released, and it loads again when scrolled back

#### Scenario: Video outside the viewport
- **WHEN** Chat history contains a video far above the visible messages
- **THEN** its bytes are not requested until it nears the viewport

#### Scenario: Video cannot be decoded
- **WHEN** a video attachment fails to load or decode
- **THEN** the message shows the download action and the chat stays usable

### Requirement: Video is not model input
Video attachments SHALL reach an execution only as files and SHALL NOT be sent to the model as image input.

#### Scenario: Video is not model input
- **WHEN** a user sends a bot an MP4
- **THEN** the execution receives it as a container file and the agent receives no image input for it

### Requirement: Start-failure warning in Chat
When a user message cannot start its execution, the message SHALL keep the failure and its reason. Chat SHALL show a warning for that message with the reason and two controls, Dismiss and Retry. Chat SHALL show the warning only while the failure is not dismissed and no later user message in the log has started an execution. Deleting the message or clearing Chat SHALL remove its warning.

#### Scenario: A later message starts
- **WHEN** a message fails to start, and the user then sends another message that starts an execution
- **THEN** Chat no longer shows the first message's warning

#### Scenario: Several unresolved failures
- **WHEN** two messages fail to start and no later message has started
- **THEN** Chat shows a warning for each of them

#### Scenario: Deleting the failed message
- **WHEN** the user deletes a message whose start failed
- **THEN** its warning disappears

### Requirement: Dismissing a start failure
Dismiss SHALL be recorded on the message on the server, so the warning stays hidden on every client and after reloads and restarts. Every attached client SHALL observe the dismissal through message events.

#### Scenario: Dismiss
- **WHEN** the user dismisses a message's start-failure warning
- **THEN** the warning disappears, and stays hidden after Chat reloads, after a server restart and on another client

#### Scenario: Dismissed failure cannot be retried
- **WHEN** a client retries a message whose failure was dismissed
- **THEN** the request is refused as a conflict and no execution starts

### Requirement: Retrying a start failure
Retry SHALL start a fresh execution linked to the same message, without posting another message. Like a post, it SHALL act for the window of the client that asked. The message SHALL show as pending while it starts, then as started, or as failed with a new reason.

#### Scenario: Retry succeeds
- **WHEN** the user retries a message whose start failed, and the execution starts
- **THEN** the warning disappears, no new message is posted, and the new execution is linked to that message

#### Scenario: Retry fails again
- **WHEN** the user retries a message and the execution still cannot start
- **THEN** the warning stays, showing the new reason

#### Scenario: Restart during a retry
- **WHEN** the server restarts while a retried message is pending
- **THEN** the message becomes started if its retried execution exists, and failed with a reason otherwise, and no further execution starts on its own

### Requirement: Retry and Dismiss are guarded
Retry and Dismiss SHALL name the message's revision and the dispatch attempt the client observed. Only a message whose start failed and was not dismissed, at that revision and attempt, SHALL be retried or dismissed. Any other request SHALL be refused as a conflict without changing the message. Each accepted retry SHALL start a new attempt, so at most one retry is accepted per failure.

#### Scenario: Concurrent retries
- **WHEN** two retry requests naming the same failed attempt arrive together
- **THEN** exactly one is accepted and makes one start attempt, and the other is refused as a conflict

#### Scenario: Late retry after a failed retry
- **WHEN** a retry naming an earlier attempt arrives after a later attempt has already failed
- **THEN** it is refused as a conflict and no execution starts

#### Scenario: Message edited elsewhere
- **WHEN** a client retries a failed message whose text another client has since edited
- **THEN** the retry is refused as a conflict, and the client shows the current text

#### Scenario: Retry a message that did not fail
- **WHEN** a client asks to retry or dismiss a message that started, is pending, or was posted by the bot
- **THEN** the request is refused as a conflict and the message is unchanged

### Requirement: Quote in the message menu

Every chat message whose text is not blank, whether the user or the bot wrote it, SHALL offer Quote as the first item of its message menu, above Edit message and Delete message. The menu SHALL open on right-click and, when the message has focus, on the context-menu key or Shift+F10. A menu opened from the keyboard SHALL appear at the message with its first item focused, SHALL be operable with Up, Down, Home, End and Enter, and SHALL return focus to the message when Escape closes it. A message whose text is empty or only whitespace SHALL NOT offer Quote.

#### Scenario: Message with only an attachment
- **WHEN** the user opens the menu on a message that has an image and no text
- **THEN** the menu offers Edit message and Delete message but not Quote

#### Scenario: Quote from the keyboard
- **WHEN** a message has focus and the user presses Shift+F10
- **THEN** the menu appears at the message with Quote focused
- **AND** pressing Enter inserts the quote and focuses the composer

#### Scenario: Dismiss from the keyboard
- **WHEN** a keyboard-opened message menu is open and the user presses Escape
- **THEN** the menu closes and the message has focus again

### Requirement: Quote text

Quote SHALL quote the message's stored text, its Markdown source, unless the user has a non-empty text selection lying wholly inside that message's body when the menu opens; then only the selected text, as displayed, SHALL be quoted. A selection outside the message, or spanning it and another message, SHALL be ignored. Choosing a quote SHALL NOT change what Edit message edits.

The quoted text SHALL have CRLF and CR line endings turned into LF and blank lines at its start and end removed; other lines SHALL be kept as they are, trailing spaces included. Each line SHALL then be prefixed with `> `, an empty line written as `>`, and the quote followed by one blank line.

Quoted text longer than 2,000 characters, counted as Unicode code points, SHALL be cut to at most 2,000 code points, at the last line break when one falls in the second half of the cut, and never inside a code point. When the cut leaves a fenced code block open, a closing fence SHALL be added. The quote SHALL then end with a `>` line and a `> …` line.

#### Scenario: Multi-line bot reply
- **WHEN** the user quotes the bot message "Build passed.\r\n\r\nDeployed to staging.\n"
- **THEN** the quote is "> Build passed.\n>\n> Deployed to staging.\n\n"

#### Scenario: Markdown is kept
- **WHEN** the user quotes a message containing a fenced code block and a list
- **THEN** every line of the fence and the list appears in the quote prefixed with `> `, unchanged otherwise

#### Scenario: Quote a selection
- **WHEN** the user selects one sentence inside a long bot message and chooses Quote on that message
- **THEN** only that sentence is quoted
- **AND** choosing Edit message on the same message still edits its full text

#### Scenario: Selection elsewhere
- **WHEN** the user has text selected in another message and chooses Quote on this message
- **THEN** the whole of this message is quoted

#### Scenario: Long message cut at a line break
- **WHEN** the user quotes a message of 10,000 characters made of 80-character lines
- **THEN** the quote holds the message's first whole lines up to 2,000 characters and ends with ">\n> …\n\n"

#### Scenario: Long message cut inside a code block
- **WHEN** the 2,000-character cut falls inside a fenced code block
- **THEN** the quote closes the fence before its `> …` line

### Requirement: Quote into the composer

Choosing Quote SHALL append the quote to the composer's draft and SHALL NOT change the existing draft text or the pending files. An empty draft SHALL become the quote. A draft that ends in a blank line SHALL be followed directly by the quote; one that ends in a single line break SHALL get one more; any other draft, whitespace-only drafts included, SHALL get a blank line before the quote. The composer SHALL then have focus with the caret at the end of the draft. Quoting SHALL NOT send anything.

#### Scenario: Quote into an empty composer
- **WHEN** the composer is empty and the user quotes the bot message "Ship it"
- **THEN** the draft is "> Ship it\n\n"
- **AND** the composer has focus with the caret at the end
- **AND** no message is sent

#### Scenario: Quote the user's own message after a draft
- **WHEN** the draft is "About this:" and the user quotes their own message "Ship it"
- **THEN** the draft is "About this:\n\n> Ship it\n\n" and the caret is at the end

#### Scenario: Draft ending in a line break
- **WHEN** the draft is "Two things:\n" and the user quotes "A"
- **THEN** the draft is "Two things:\n\n> A\n\n"

#### Scenario: Two quotes in a row
- **WHEN** the user quotes "A" and then quotes "B"
- **THEN** the draft is "> A\n\n> B\n\n"

#### Scenario: Pending files are kept
- **WHEN** an image is pending in the composer and the user quotes a message
- **THEN** the image is still pending

### Requirement: Terminay actions in the message log
When a live execution of a bot makes a recorded Terminay call, the server SHALL record one action entry in that bot's message log once the tool's handler has finished, whether the call succeeded or failed. The recorded calls SHALL be exactly these, and no others:

- terminals: `open_terminal`, `split_terminal`, `write_terminal`, `run_command`, `close_terminal`, `focus_terminal`, `rename_terminal`, `update_terminal`, `move_terminal_to_project`, `run_macro`, `cancel_macro`;
- tabs, folders and files: `focus_tab`, `move_tab`, `resize_pane`, `arrange_tabs`, `close_tab`, `focus_home`, `select_folder`, `create_folder`, `rename_folder`, `delete_folder`, `reorder_folders`, `move_tab_to_folder`, `open_file`;
- projects and windows: `create_project`, `update_project`, `move_project`, `close_project`, `focus_project`, `open_workspace_window`, `rename_workspace_window`, `close_workspace_window`;
- workflows: `create_workflow`, `update_workflow`, `delete_workflow`, `update_workflow_step`, `set_workflow_title`, `create_workflow_template`, `update_workflow_template`, `delete_workflow_template`;
- automations: `create_automation`, `update_automation`, `delete_automation`, `set_automation_enabled`, `run_automation`, `stop_automation_run`, `remove_automation_run`, `prune_automation_runs`, `dismiss_missed_runs`;
- settings: `update_settings`, `save_shell_profile`, `delete_shell_profile`, `reorder_shell_profiles`, `set_default_shell_profile`;
- the bot's runtime trigger tools `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable` and `triggers_run`.

The only other action entry SHALL be the Remembered entry, which the server records when it adds a line to the bot's memory index (see Remembered entries).

A call refused before its operation is dispatched, because the capability is invalid, revoked or names no execution of that bot, SHALL NOT be recorded. An action whose message log was cleared while the call ran SHALL NOT be recorded.

#### Scenario: Bot creates a project
- **WHEN** an execution of a bot with Terminay MCP access calls `create_project` named "api" and it succeeds
- **THEN** the bot's log gains one action entry reading Created the project “api”, with outcome done and the new project as its link target

#### Scenario: Read calls are not recorded
- **WHEN** an execution calls `list_terminals`, `read_terminal`, `get_workflow` and `wait_for_idle`
- **THEN** the bot's log gains no entry

#### Scenario: Failed call
- **WHEN** an execution calls `create_automation` while Full Automation Management is Never Allow
- **THEN** the bot's log gains one action entry with outcome failed and a reason naming the permission refusal

#### Scenario: Bot creates a trigger
- **WHEN** an execution creates a trigger through its runtime trigger tools
- **THEN** the bot's log gains one action entry with that trigger as its link target

#### Scenario: Revoked capability
- **WHEN** a bot's Terminay MCP access is turned off and its running execution's next Terminay MCP call fails as revoked
- **THEN** the bot's log gains no entry for that call

#### Scenario: Chat cleared during a call
- **WHEN** the user clears a bot's chat while one of its `run_command` calls is still running
- **THEN** the cleared log gains no entry for that call

#### Scenario: Bot titles a workflow

- **WHEN** an execution calls `set_workflow_title` with "#35 Login rate limiter lockout" for a terminal and it succeeds
- **THEN** the bot's log gains one action entry that quotes that title, names the terminal, and links to it

#### Scenario: Bot deletes a workflow by its id

- **WHEN** an execution calls `delete_workflow` with a workflow id and no terminal and it succeeds
- **THEN** the bot's log gains one action entry reading Deleted a workflow, which names no terminal and links to nothing

### Requirement: Action entry content

An action entry SHALL be authored by the bot, linked to its execution, and SHALL carry the tool's name, a description in Terminay's own words, its outcome, a failure reason for a failed call, a count, and a link target when the call created or addressed one. The description SHALL be in the past tense when the call was done and SHALL start "Couldn't" when it failed. The description and reason SHALL be redacted like the bot's own posts before they are cut and stored; when redaction fails, nothing SHALL be recorded. The description SHALL be at most 512 bytes and SHALL name terminals and projects by their display names. It SHALL quote only what the agent asked for, cut to 80 characters for a command and 60 for a name, and SHALL NEVER contain terminal output, setting values, file contents or a tool's result. The reason SHALL be at most 200 bytes, taken from the error code and message the tool returned. A Remembered entry is the one exception to what a description may quote: it quotes the line the server added to the memory index, as Remembered entries specifies.

#### Scenario: Run command describes the command, not its output
- **WHEN** an execution calls `run_command` with `npm test` in the terminal titled "api"
- **THEN** the action entry reads Ran `npm test` in the terminal “api”, links to that terminal, and contains none of the command's output

#### Scenario: Secret in a command
- **WHEN** an execution runs a command containing a value Terminay injected into the bot as a secret
- **THEN** the action entry shows that value redacted

### Requirement: Action link targets

A link target SHALL name a project, a terminal with its project, a terminal's workflow, an automation, a workflow template, one of the bot's own triggers, Settings, or the bot's memory index, by server ID. The server SHALL resolve it from the terminal or project the call addressed and from the call's result, never from the bot's text; a Remembered entry's target SHALL always be the memory index of the bot whose log holds it. A terminal target SHALL name the terminal by its session and by the project it is in once the call has finished. A call that closed or deleted its target, or that failed without addressing an existing one, SHALL carry no link target.

#### Scenario: Moved terminal
- **WHEN** an execution moves the terminal titled "api" to the project "web"
- **THEN** the action entry links to that terminal in "web"

#### Scenario: Failed trigger change names an unknown trigger
- **WHEN** an execution's `triggers_update` fails because the trigger ID it gave is not one of the bot's triggers
- **THEN** the failed action entry has no link target

#### Scenario: Remembered entry targets the index
- **WHEN** the server records a Remembered entry
- **THEN** its link target is the memory index of the same bot, whatever the recorded line says

### Requirement: Folding repeated actions
When the newest entry of the place an action is recorded in, its thread or the top level, is an action entry from the same execution with the same tool, description, outcome, reason and link target, the server SHALL fold the new action into it, increasing its count and revision, instead of adding an entry. The folded entry SHALL keep its place in the log.

#### Scenario: Repeated typing folds
- **WHEN** an execution calls `write_terminal` five times in a row on the terminal titled "api" and each call succeeds
- **THEN** the log holds one action entry for it with a count of five

#### Scenario: Different commands do not fold
- **WHEN** an execution runs `npm test` and then `npm run build` in the same terminal
- **THEN** the log holds two action entries

#### Scenario: Another thread's action lands between repeats
- **WHEN** an execution working in thread M types into the same terminal twice, and an execution working in thread N records an action between the two
- **THEN** M holds one action entry with a count of two, and N holds its own entry

### Requirement: Action entry storage
Recording SHALL NOT delay or change the result of the call it records, and a failure to record SHALL NOT fail the call. A bot's log SHALL hold at most 2,000 action entries; recording one beyond that SHALL remove the oldest action entries, and never a message. Action entries SHALL NOT count against the history limit that refuses new messages.

#### Scenario: Busy bot
- **WHEN** a bot whose log holds 2,000 action entries and 50 messages records another action
- **THEN** its oldest action entry is removed, every message remains, and the user can still post

### Requirement: Action entries are not posts
An action entry SHALL NOT raise or change a bot notification, SHALL NOT count as an unacknowledged post or an unread message, and SHALL NOT start an execution. It SHALL be refused by message edit and delete, and SHALL be removed by Clear chat. Execution briefings SHALL leave action entries out of their recent message excerpts, thread excerpts, reply counts and message counts, a mentioned bot's thread included. Runtime message list, search and get SHALL return action entries marked as actions, with their description as text. A client SHALL NOT show an entry whose action data is malformed.

#### Scenario: No notification
- **WHEN** a bot whose posts are all acknowledged records three action entries and posts nothing
- **THEN** no bot notification is raised and Chat shows no unread divider when opened

#### Scenario: Pending notification unchanged
- **WHEN** a bot has one unacknowledged post with a notification and then records two action entries
- **THEN** the notification still counts one post and shows that post

#### Scenario: Edit refused
- **WHEN** a client asks to edit or delete an action entry
- **THEN** the request is refused and the entry is unchanged

#### Scenario: Clear chat
- **WHEN** the user clears a bot's chat
- **THEN** its action entries are removed with its messages

#### Scenario: Briefing for a busy thread
- **WHEN** the user replies in thread M, whose newest ten entries are actions recorded after four replies
- **THEN** the execution's briefing carries the latest replies of M and no action, and gives the reply count without the actions

### Requirement: Action rows in Chat
Chat SHALL show each action entry at its place in the log as one compact row, without an avatar or author header, aligned with message text and set in smaller, muted type than a message. A row SHALL show an icon for its link target's kind, the description, a done or failed mark, a ×N count when it holds more than one action, and the time on hover. A failed row SHALL show its reason. A row SHALL offer no message menu.

Consecutive action rows SHALL be shown as one tight group. A group of more than three rows SHALL show its latest three and a control naming how many earlier actions are hidden, which shows them all. A group the user expanded SHALL stay expanded as rows arrive or fold into it. The unread divider SHALL never sit above an action row.

Where Chat is 600px wide or more, each row's icon and the text of the control for earlier actions SHALL start on the same line as the text of the messages around the group, and the group SHALL be spaced as a row of Chat: the same gap and padding as a message, never overlapping the row above, its tint or its thread bar.

#### Scenario: Long run of actions
- **WHEN** a bot records six action entries in a row between two messages
- **THEN** Chat shows one group with the latest three rows and a control saying 3 earlier actions, and activating it shows all six

#### Scenario: Failed row
- **WHEN** Chat shows an action entry whose outcome is failed
- **THEN** its row shows a failed mark and the reason

#### Scenario: Action reaches Chat
- **WHEN** a bot execution's `open_terminal` call succeeds while its Chat is open
- **THEN** a row for it appears without reloading Chat

#### Scenario: Wide Chat keeps the message column
- **WHEN** Chat is 1280px wide and shows your message with a thread bar, followed by a top-level action group and the bot's reply, collapsed or expanded
- **THEN** each row's icon and the control for earlier actions start at the left edge of your message's text, and the gap and padding around the group equal those of a message

### Requirement: Narrow Chat gives its width to the words
Where the bot tab is narrower than 600px, Chat SHALL show each message's avatar as a 20px mark on its header line, before the name, and SHALL start the message's text, thread bar and action group on the row's own edge rather than past an avatar column.

An action group of more than one row SHALL fold to one full-width summary row that names how many actions it holds, the latest action with its done or failed mark, and how many failed when any did. Activating the summary SHALL show every row of the group in place, full width, and activating it again SHALL fold them. A group of one row SHALL show that row.

An action group SHALL sit inside the block of the message before it: joined to it with no gap, edge to edge, with that message's tint and selection fill.

#### Scenario: Phone-width message with a thread and actions
- **WHEN** Chat is 390px wide and shows your message with a thread bar, followed by four top-level actions, one of them failed
- **THEN** your message's text starts within 16px of its row's left edge, its avatar sits on the header line before your name, and below the thread bar one summary row says 4 actions, the latest action and 1 failed, joined to your message's tinted block

#### Scenario: Opening the summary
- **WHEN** the user activates that summary row
- **THEN** all four rows show inside the same block, each starting on the edge of the message text, and activating the summary again folds them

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

### Requirement: Message threads

A message MAY be posted as a reply in a thread. A thread SHALL be named by its root: a top-level message that is not itself a reply. A reply SHALL record the root's ID as its `threadId`. Threads SHALL be one level deep: a post that names a reply as its thread SHALL be stored in that reply's thread. A post that names a message that does not exist, has been deleted or belongs to another bot SHALL be refused with no message created and no execution started. A message posted without a thread SHALL be top-level. Threads SHALL NOT change author provenance, ordering, revisions, attachments or idempotency: a reply has its own ID, sequence and revision in the same log. The idempotency key SHALL be checked before the thread is resolved: a retried post with the same key, content and requested thread SHALL return the original reply even if the message it named has since been deleted, and a post reusing a key with a different requested thread SHALL be refused as a conflict.

Deleting a root SHALL delete every reply in its thread. Deleting a reply SHALL leave its root and the other replies. Editing a root or a reply SHALL change only that message. Clearing the chat SHALL remove every thread.

#### Scenario: User replies in a thread
- **WHEN** the user posts "Use staging" with the thread set to Bird's top-level message M
- **THEN** the message is stored with `threadId` M and does not appear among top-level messages

#### Scenario: Reply to a reply
- **WHEN** a post names reply R of thread M as its thread
- **THEN** the post is stored with `threadId` M

#### Scenario: Unknown or deleted root
- **WHEN** a post names a deleted message, an unknown ID or another bot's message as its thread
- **THEN** it is refused, no message is created and no execution starts

#### Scenario: Retry after the named reply was deleted
- **WHEN** a post naming reply R as its thread succeeds, R is then deleted, and the client retries with the same idempotency key and content
- **THEN** the original reply is returned and no second message or execution is created

#### Scenario: Same key, different thread
- **WHEN** a post reuses an idempotency key with the same text but a different thread
- **THEN** it is refused as a conflict and no message is created

#### Scenario: Delete a root
- **WHEN** the user deletes a root whose thread has three replies
- **THEN** the root and its three replies are deleted, and the attachments only they referenced are removed

#### Scenario: Delete one reply
- **WHEN** the user deletes one of three replies in a thread
- **THEN** the root and the two other replies remain and the root's reply count becomes 2

### Requirement: Thread reads and events

A message list without a thread SHALL return top-level messages only. A list naming a thread SHALL return that thread's replies and action entries, newest first, or its replies alone when asked to leave action entries out, with the same page size, response-size bound, scope-bound cursors and snapshot rules as the top-level list; its cursor SHALL be refused for any other thread or for the top-level list. A list with a search SHALL match top-level messages and replies alike, unless it names a thread, when it SHALL match only that thread's entries. Every message and summary SHALL carry its `threadId`, or none for a top-level message.

A root with at least one reply or action entry in its thread SHALL carry a thread summary: its reply count, the time and sequence of its latest reply, the sequence of its latest bot reply, and which authors, the user or the bot, have replied, most recent first. Action entries SHALL NOT count as replies: when the thread holds any, the summary SHALL also carry how many actions they stand for, repeats included, and the time and sequence of the latest, a folded repeat being the latest when it happened last. A thread with no replies SHALL report a reply count of 0, no authors, and a null time and sequence for its latest reply. A root with neither SHALL carry none. The summary SHALL be derived from the replies and action entries present when it is read, so edits, deletions and clears are reflected without stored counters, and SHALL NOT be persisted with the root or change the root's revision.

Posting or deleting a reply, and recording or folding an action entry in a thread, SHALL emit, besides the entry's own event, a `message.thread` event whose subject is the root, so clients and executions following events can refresh the root's summary. Events SHALL remain bounded summaries without bodies.

#### Scenario: Main stream excludes replies
- **WHEN** Bird's log holds two top-level messages and one of them has four replies
- **THEN** the top-level list returns two items, and the one with replies carries a summary with a reply count of 4

#### Scenario: Summary survives a root edit
- **WHEN** a root with two replies is edited and its execution dispatch is updated, and the server restarts
- **THEN** the root's revision reflects only the edit and its summary still reports two replies

#### Scenario: Read a thread
- **WHEN** a client lists thread M with a limit of 2 and its thread has five replies
- **THEN** it receives the two newest replies and a cursor that continues to the older replies of M only

#### Scenario: Cursor from another thread
- **WHEN** a cursor issued for thread M is used to list thread N or the top-level list
- **THEN** the request is refused without revealing the other scope

#### Scenario: Search finds a reply
- **WHEN** a client searches for "staging" and only a reply in thread M contains it
- **THEN** the result contains that reply with `threadId` M

#### Scenario: Reply event
- **WHEN** Bird posts a reply in thread M
- **THEN** the event stream carries `message.posted` for the reply and `message.thread` for M

#### Scenario: Action in a thread
- **WHEN** an execution working in thread M, which has two replies, types into a terminal three times in a row
- **THEN** M's summary still reports two replies and their latest time, and reports three actions, and the event stream carries `message.thread` for M

#### Scenario: Thread with only actions
- **WHEN** an execution records an action in the thread of top-level message M before anyone replied
- **THEN** M carries a summary with a reply count of 0 and one action, and the action is absent from the top-level list

### Requirement: Thread runtime tools

`chat_post` SHALL accept an optional `threadId`. With it, the bot's post SHALL be a reply in that thread under the rules of Message threads; without it, a top-level message. `chat_list` SHALL accept an optional `threadId` and then list that thread's replies and action entries, or its replies alone when asked to leave actions out. `chat_list` summaries and `chat_get` SHALL show each message's `threadId` and a root's thread summary. A thread named by a runtime tool SHALL belong to the calling execution's bot; any other SHALL be refused without revealing whether it exists. Runtime tools SHALL stay within their existing item, byte and authority bounds.

#### Scenario: Bot replies in a thread
- **WHEN** a live execution calls `chat_post` with text "Done" and `threadId` M
- **THEN** a bot reply with `threadId` M is stored and Chat shows it in M's thread, not in the main stream

#### Scenario: Bot reads a thread
- **WHEN** a live execution calls `chat_list` with `threadId` M
- **THEN** it receives bounded summaries of M's replies and a continuation cursor when more remain

#### Scenario: Another bot's thread
- **WHEN** an execution calls `chat_post` with the ID of another bot's message as `threadId`
- **THEN** the post is refused and neither bot's log changes

### Requirement: Executions from a thread reply

A user reply in a thread SHALL start a fresh execution, as any accepted user message does. That execution's briefing SHALL name the thread's root ID, carry a bounded excerpt of the root with its author, the thread's reply count and bounded excerpts of its latest replies, and SHALL tell the agent to answer in that thread by passing the root ID as `threadId` to `chat_post` and to read more of it with `chat_list`. Thread context SHALL count towards the briefing budget and SHALL be trimmed as Briefings trim in a fixed order requires. An execution started by a top-level message SHALL carry no thread context, and its briefing SHALL tell the agent to reply in that message's thread by passing the message's ID as `threadId`, for progress updates and the final result as well as the answer. Every briefing SHALL explain that threads are one level deep, that top-level lists show only top-level messages with a reply-count summary and not the replies, and that the agent should read a thread with `chat_list` and its `threadId` when the thread looks relevant to its task.

#### Scenario: Reply starts a threaded execution
- **WHEN** the user replies "and the logs?" in thread M
- **THEN** a fresh execution starts whose briefing names M, its root excerpt and latest replies, and instructs the agent to post with `threadId` M

#### Scenario: Top-level message beside an active thread
- **WHEN** the user posts a top-level message while message M has 6 replies
- **THEN** the briefing lists M with a reply count of 6 and no reply text, and explains that the agent can read M's thread with `chat_list` and `threadId` M when it is relevant

#### Scenario: Large thread
- **WHEN** the user replies in a thread with 200 long replies
- **THEN** the briefing stays within its budget and keeps the trigger message and the thread's root ID

#### Scenario: Top-level message starts a threaded answer
- **WHEN** the user posts the top-level message M "can you implement X"
- **THEN** the execution's briefing tells the agent to reply in M's thread with `threadId` M, including progress updates and the final result

### Requirement: Reply in thread

Each top-level message in Chat SHALL offer **Reply in thread**, both as the toolbar's **Reply** action and as an item of its message menu after Quote. A reply SHALL NOT offer Reply in thread. A root with replies SHALL show a reply bar beneath it naming who has replied, the reply count and when the latest reply was posted, or a later action recorded (see Reply bar shows a thread's actions); activating the reply bar SHALL open that thread. Thread replies SHALL NOT appear in the main stream, and the unread divider SHALL count top-level messages only.

#### Scenario: Start a thread from the hover action

- **WHEN** the user points at a bot message and activates Reply
- **THEN** the thread panel opens for that message
- **AND** its composer does not have focus

#### Scenario: Reply bar

- **WHEN** a root has three replies, the latest from the bot five minutes ago
- **THEN** the reply bar under it shows the bot's avatar, "3 replies" and the latest reply's time

#### Scenario: New replies while away

- **WHEN** the bot replies in thread M while the user is on another screen, and the user then opens Chat
- **THEN** M's reply bar is marked new, reading "1 reply · new" in the accent colour, and the main stream gains no message for the reply

#### Scenario: Only the user replied since

- **WHEN** thread M's only bot reply is older than this device's read position and the user has replied since
- **THEN** M's reply bar is not marked new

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

### Requirement: Thread notifications

A bot's reply in a thread SHALL count as a bot post for its notification, its excerpt and its acknowledgement, exactly as a top-level post does. Whatever acknowledges a bot's posts in Chat SHALL acknowledge through the latest sequence the client has observed, where a client has observed a reply when it shows the reply's root with a summary whose latest reply sequence covers it, or shows the reply in an open thread panel. Threads SHALL NOT add any new cause of acknowledgement: a reply arriving while Chat is shown SHALL NOT acknowledge it by itself.

#### Scenario: Bot replies in a thread while Chat is not shown
- **WHEN** Bird replies in thread M while nobody views Bird's Chat
- **THEN** Bird's notification counts the reply and shows its excerpt

#### Scenario: Acting in Chat acknowledges thread replies
- **WHEN** Bird's notification covers one thread reply and the user, in Bird's Chat where M's reply bar shows it, acts in Chat
- **THEN** the acknowledgement covers that reply and Bird's notification is removed

#### Scenario: Deleting the thread updates the notification
- **WHEN** Bird's notification covers only replies in thread M and M is deleted
- **THEN** Bird's notification is removed

### Requirement: Outcome reporting tool

The runtime tools SHALL include `outcome_report`, which a live execution uses to report its judged outcome as specified by bot-execution-resilience. It SHALL be bound to the calling execution and bot like every runtime tool. It SHALL NOT need the shell work lease. It SHALL accept an idempotency key, so that a retried report does not post a second chat message, and SHALL take the observed trigger revision as the trigger tools do. A revoked or ended execution SHALL NOT report an outcome. A briefing SHALL tell the agent when to use each disposition: `outside-control` for failures it cannot act on, `needs-human` only when it cannot continue without a person, and `fixed` after it repaired its own trigger, condition or script.

#### Scenario: Retried report

- **WHEN** an execution sends `outcome_report` with `needs-human` twice with the same idempotency key
- **THEN** one chat message is posted and the second call returns the first result

#### Scenario: Revoked execution

- **WHEN** a stopped execution sends `outcome_report`
- **THEN** it is refused and nothing is stored or posted

### Requirement: Inline transcript images are bounded by their transcript
An image that a bot message's Markdown names by a path in the bot's container SHALL be no taller than 40% of the visible content height of the transcript area that contains it, excluding that area's padding, and no wider than its content width. It SHALL keep its aspect ratio, never stretched or cropped, and SHALL show at its natural size within both bounds. The bound SHALL follow the area as its size changes, in Chat and in a thread panel.

#### Scenario: Bot posts a large image
- **WHEN** a bot message's Markdown names a container image whose natural height is greater than the Chat transcript's visible height
- **THEN** the image is shown no taller than 40% of that visible height, with its natural aspect ratio

#### Scenario: Tall image
- **WHEN** a bot message's Markdown names a container image that is much taller than it is wide
- **THEN** the image is shown no taller than 40% of the transcript's visible height, its width reduced in proportion, and it is not cropped

#### Scenario: Wide image
- **WHEN** a bot message's Markdown names a container image that is wider than the transcript's content width
- **THEN** the image is shown no wider than the content width, its height reduced in proportion, and no taller than 40% of the transcript's visible height

#### Scenario: Small image
- **WHEN** a bot message's Markdown names a container image smaller than both bounds
- **THEN** the image is shown at its natural size

#### Scenario: Window is resized
- **WHEN** the window is made shorter or taller while a container image is shown in Chat
- **THEN** the image's displayed height stays within 40% of the transcript's new visible height, with its natural aspect ratio

#### Scenario: Transcript shrinks inside a fixed window
- **WHEN** the composer grows with a multi-line draft, making the Chat transcript shorter while the window size is unchanged
- **THEN** a container image's displayed height stays within 40% of the transcript's new visible height

#### Scenario: Thread panel
- **WHEN** a container image is shown in a thread panel
- **THEN** it is no taller than 40% of that panel's visible transcript height

### Requirement: Image attachments show as fixed-size thumbnails
An image attachment on a user or bot message SHALL show as a thumbnail whose longer side is 100px, scaled up or down to the nearest whole pixel, never stretched or cropped. A side too thin to press SHALL be as long as the smallest press target, with the image inside at its own shape. The size SHALL NOT follow the window, the transcript, the composer or content zoom. While its size is not yet known, a 100px square SHALL hold its place. One message's thumbnails SHALL share a line and wrap inside the message. This applies in Chat, in a thread panel and while a message is being sent.

#### Scenario: Landscape, portrait and square images
- **WHEN** messages carry images of 1200 by 800, 800 by 1200 and 640 by 640 pixels
- **THEN** they show 100px wide and 67px tall, 67px wide and 100px tall, and 100px by 100px

#### Scenario: Tiny and huge images
- **WHEN** messages carry images of 16 by 16 and 5000 by 3000 pixels
- **THEN** they show 100px by 100px, and 100px wide and 60px tall

#### Scenario: Very long strip
- **WHEN** a message carries an image of 3000 by 100 pixels
- **THEN** for a mouse its thumbnail is 100px wide and 32px tall, with the image inside it neither stretched nor cropped

#### Scenario: Very tall ribbon
- **WHEN** a message carries an image of 100 by 3000 pixels
- **THEN** for a mouse its thumbnail is 32px wide and 100px tall, with the image inside it neither stretched nor cropped

#### Scenario: Bot posts an image attachment
- **WHEN** a bot message carries an image attachment of 1000 by 500 pixels
- **THEN** it shows 100px wide and 50px tall

#### Scenario: Thread panel
- **WHEN** a message with an image attachment is shown in a thread panel
- **THEN** its thumbnail has the size it has in Chat

#### Scenario: Content zoom
- **WHEN** the user zooms the content in while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Window is resized
- **WHEN** the window is made shorter or taller while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Composer grows
- **WHEN** a multi-line draft makes the composer taller while a thumbnail is shown
- **THEN** the thumbnail's size does not change

#### Scenario: Several images in one message
- **WHEN** a message carries four images and the transcript is wide enough for them
- **THEN** the four thumbnails sit on one line

#### Scenario: Images wrap in a narrow window
- **WHEN** a message carries four images in a window 390px wide
- **THEN** the thumbnails continue on a further line, and none passes the message's edge

#### Scenario: Message being sent
- **WHEN** a message with an image is marked as sending and is then stored
- **THEN** the image has the same size before and after

#### Scenario: Image still loading
- **WHEN** a stored message's image has not been read yet
- **THEN** a 100px square stands where its thumbnail will be, named as loading

#### Scenario: Names that look like Markdown
- **WHEN** a message carries two images whose names each hold a backtick
- **THEN** both thumbnails show, each under its own name

#### Scenario: Opening a thumbnail
- **WHEN** the user activates a thumbnail
- **THEN** the image opens in a preview tab at more than its thumbnail size

### Requirement: Audio types come from a bounded content check
Audio SHALL be recognised from at most the first 64 bytes of content, by the same bounded check as video, so a file gets the same type whether it is accepted or refused for size. A format's header SHALL be complete and well formed within those bytes to be recognised; truncated, malformed or unrecognised content SHALL be `application/octet-stream`. Recognition SHALL NOT imply the payload after the header decodes.

#### Scenario: MP3 with an ID3 tag
- **WHEN** content starts with a complete 10-byte ID3v2 header of major version 2, 3 or 4, a minor version other than `0xFF`, no flag bit that version reserves, and four size bytes each below `0x80`
- **THEN** its type is `audio/mpeg`

#### Scenario: Bare MP3 frame
- **WHEN** content starts with a 4-byte MPEG Layer III frame header with 11 sync bits, a version that is not reserved, a bitrate index from 1 to 14 and a sample-rate index from 0 to 2
- **THEN** its type is `audio/mpeg`

#### Scenario: WAV, FLAC and M4A
- **WHEN** content starts with `RIFF`, four size bytes and `WAVE`; or with `fLaC`; or with an `ftyp` box whose major brand is `M4A `
- **THEN** its type is respectively `audio/wav`, `audio/flac` or `audio/mp4`

#### Scenario: Ogg Vorbis and Opus
- **WHEN** content starts with an `OggS` page of version 0 that begins a stream, whose segment table and first packet start lie within the first 64 bytes, and whose first packet, of the length its lacing values declare, is at least 30 bytes and starts with `\x01vorbis` or at least 19 bytes and starts with `OpusHead`
- **THEN** its type is `audio/ogg`

#### Scenario: Look-alikes stay opaque
- **WHEN** content is an Ogg page carrying Theora video, a `RIFF` file that is neither `WAVE` nor WebP, an ID3 header with an unknown version, a reserved flag bit set or a size byte of `0x80` or more, an Ogg page whose first packet is empty or shorter than its codec header, or a frame header with a reserved version, layer, bitrate or sample rate
- **THEN** its type is `application/octet-stream` and it shows as a file chip

#### Scenario: Truncated audio headers stay opaque
- **WHEN** content is only `ID3\x04\x00`, `RIFF` with no form type, `OggS` cut before its first packet, `fLa`, or the first two bytes of a frame header
- **THEN** its type is `application/octet-stream`

#### Scenario: Oversized audio keeps its type
- **WHEN** a bot attaches a 7 MiB FLAC
- **THEN** the post is refused with an error stating its size, the type `audio/flac` and the 5 MiB limit for non-image attachments

### Requirement: Inline audio attachments
Chat SHALL render an attachment whose recorded type is `audio/mpeg`, `audio/wav`, `audio/ogg`, `audio/flac` or `audio/mp4` as a compact mini player: a first line with the attachment's name, size and a download button, and one control row with a play/pause button, a seek bar and the elapsed and total time. The player SHALL be given only a `blob:` URL created from bytes whose type, as returned by the attachment operation, is the same audio type. The download button SHALL save the attachment's exact bytes through the host's save flow.

#### Scenario: Audio plays in Chat
- **WHEN** a user posts a WAV and then presses its play button
- **THEN** the clip plays, the button becomes a pause button and the elapsed time advances
- **AND** the player shows the clip's total time

#### Scenario: Seek
- **WHEN** the user moves the seek bar of a loaded clip to its midpoint
- **THEN** the playback position and the elapsed time move to about half the total time

#### Scenario: Download audio
- **WHEN** the user activates an audio player's download button, whether or not its bytes have loaded for playback
- **THEN** the attachment's exact bytes are saved through the host's save flow under its name
- **AND** if the save fails, the player shows the error and stays usable

#### Scenario: Misnamed file is not played as audio
- **WHEN** a message carries a text file named `song.mp3`
- **THEN** it shows as a file chip and no audio player is created

#### Scenario: Recorded type disagrees with the bytes
- **WHEN** an attachment recorded as `audio/mpeg` is returned by the attachment operation as `application/octet-stream`
- **THEN** no audio element receives its bytes and the message shows its file chip

### Requirement: Audio player behaviour
An audio player SHALL NOT autoplay, loop or start muted. Before the total time is known it SHALL show the elapsed time with `--:--` as the total and keep the seek bar disabled. When a clip plays to its end it SHALL return to the paused state at the start. If starting playback is refused, the player SHALL stay paused and usable.

#### Scenario: Duration not yet known
- **WHEN** a clip's bytes are loading or its metadata has not been read
- **THEN** the player shows `0:00 / --:--` and its seek bar is disabled

#### Scenario: Clip ends
- **WHEN** a playing clip reaches its end
- **THEN** its button shows play and its elapsed time returns to `0:00`

#### Scenario: Play refused
- **WHEN** the media element refuses to start playback
- **THEN** the player shows play and the user can try again

### Requirement: Audio plays one clip at a time and only while shown
Starting one audio player SHALL pause any other audio player playing in the same workspace window, including one in a thread panel or another bot's Chat. A playing player SHALL pause when it is no longer displayed, such as when the user leaves Chat, switches away from the bot tab or closes the thread panel that shows it. Hiding or minimising the window alone SHALL NOT pause it.

#### Scenario: One clip at a time
- **WHEN** a clip in the main Chat is playing and the user starts a clip in an open thread panel
- **THEN** the first clip pauses

#### Scenario: Leaving Chat stops sound
- **WHEN** a clip is playing and the user switches the bot tab from Chat to another view
- **THEN** the clip pauses

### Requirement: Audio player is keyboard operable
The play/pause button, seek bar and download button SHALL be reachable with Tab and operable with the keyboard, and their accessible names SHALL include the attachment's name. The seek bar SHALL expose the elapsed time as its value text.

#### Scenario: Keyboard playback
- **WHEN** the user tabs to a loaded clip's play button and presses Space, then tabs to its seek bar and presses the right arrow key
- **THEN** the clip plays and its position moves forward
- **AND** the controls are announced as `Play song.wav` or `Pause song.wav`, `Seek song.wav` and `Download song.wav`

### Requirement: Audio attachments load on demand
An audio player SHALL load its attachment's bytes through the authorized attachment operation only when it nears the viewport. A paused player far from the viewport SHALL release its loaded bytes and load them again when it returns. A load that finishes after the player is gone SHALL be discarded. If the audio cannot be loaded or decoded, the message SHALL show its file chip without a broken player.

#### Scenario: Audio outside the viewport
- **WHEN** Chat history contains an audio attachment far above the visible messages
- **THEN** its bytes are not requested until it nears the viewport

#### Scenario: Audio scrolled far away
- **WHEN** a paused clip that has loaded is scrolled far from the viewport
- **THEN** its loaded bytes are released, and it loads again when scrolled back

#### Scenario: Late load discarded
- **WHEN** a player is removed while its bytes are still loading
- **THEN** the request is aborted and no `blob:` URL is left behind

#### Scenario: Audio cannot be decoded
- **WHEN** an attachment typed `audio/mpeg` fails to decode
- **THEN** the message shows a file chip that downloads it, and the chat stays usable

### Requirement: Audio is not model input
Audio attachments SHALL reach an execution only as files and SHALL NOT be sent to the model as image or audio input.

#### Scenario: Audio is not model input
- **WHEN** a user sends a bot an MP3 named `song.mp3`
- **THEN** the execution receives it as a container file with the `.mp3` extension, the briefing lists its type `audio/mpeg`, and the agent receives no image or audio input for it

#### Scenario: Misnamed audio is delivered by its offered extension
- **WHEN** a user sends MP3 bytes named `song.dat`
- **THEN** the execution's container file uses the `.dat` extension and the briefing lists the type `audio/mpeg`

### Requirement: Opening a thread leaves the reply composer unfocused

Opening a thread, whether from the Reply in thread action, the message menu or a reply bar, and including switching from one open thread to another, SHALL NOT focus any text field, so a touch device does not raise its on-screen keyboard. Focus SHALL move to the thread panel itself, from which Tab reaches its controls and, with no menu or dialog open, Escape closes the panel. The reply composer SHALL take focus when the user taps, clicks or tabs to it, or uses an action that puts text into it, such as Quote.

#### Scenario: Open a thread from the reply bar on a phone
- **WHEN** a user on a touch device taps a root's reply bar
- **THEN** the thread panel has focus, no text field does, and the on-screen keyboard stays down

#### Scenario: Open a thread from the message menu by keyboard
- **WHEN** a keyboard user chooses Reply in thread from a message's menu
- **THEN** the thread panel has focus rather than the message or the composer
- **AND** pressing Escape closes the panel and focuses the root message

#### Scenario: Reach the composer with Tab
- **WHEN** a thread has just opened and the user presses Tab repeatedly
- **THEN** focus moves through the panel's controls and reaches the reply composer

#### Scenario: Escape with a menu open
- **WHEN** a message menu is open in the thread panel and the user presses Escape
- **THEN** the menu closes and the panel stays open
- **AND** pressing Escape again closes the panel

#### Scenario: Switch threads
- **WHEN** thread M's panel is open and the user opens thread N
- **THEN** N's panel has focus and its composer does not

#### Scenario: Choose to reply
- **WHEN** a thread is open and the user taps its reply composer
- **THEN** the composer takes focus

### Requirement: Remembered entries

When the server appends a line to a bot's memory index for a remember execution (see terminay-bots, Remembering rules), it SHALL record one action entry in that bot's message log. The entry SHALL be linked to the remember execution, SHALL have the tool name `remember`, the outcome done, and the bot's memory index as its link target. Its description SHALL be `Remembered: ` followed by the line that was appended, after the line has been redacted and cut to fit the 512-byte description limit. The server SHALL record at most one Remembered entry per remember execution, in the order and with the recovery that terminay-bots' Recording a remembered rule completes once sets out. It SHALL record no entry when nothing was appended, no entry when the log was cleared after the rule was marked, and no failed Remembered entry. A Remembered entry SHALL be an action entry in every other respect: it raises no notification, is not unread, starts no execution, cannot be edited or deleted alone, folds like any other action entry, and is left out of briefings. Removing or editing the line in the memory index SHALL NOT change the entry.

#### Scenario: Rule recorded
- **WHEN** a remember execution's line is appended to the index while the user's Chat is open
- **THEN** a row reading Remembered: followed by that line appears without reloading, with an Open memories link, and no notification is raised

#### Scenario: Nothing recorded
- **WHEN** a remember execution answers NONE, fails, or answers a line the index already holds
- **THEN** the bot's log gains no entry

#### Scenario: Secret in a rule
- **WHEN** the recorded line contains a value Terminay injected into the bot as a secret
- **THEN** both the index line and the Remembered entry show that value redacted

#### Scenario: Restart completes a missing entry
- **WHEN** the server stops after a remember line was appended and before its entry was recorded
- **THEN** after restart the bot's log holds exactly one Remembered entry for that remember execution

### Requirement: Reply bar shows each replier

A root's thread summary SHALL name the bots that have replied, most recent first, each once by its ID: the log's own bot for its replies, and the posting bot for a reply another bot posted. The reply bar SHALL show one face per replier, most recent first, at most four: the user's when the user has replied, and each bot's own avatar, named on hover. A reply another bot posted SHALL show that bot, never the bot whose chat it is.

#### Scenario: Same bot replied

- **WHEN** in Bird's Chat only Bird has replied in a root's thread
- **THEN** the reply bar under it shows Bird's avatar

#### Scenario: Another bot replied

- **WHEN** in Bird's Chat the user mentions Owl in a root and only Owl has replied in its thread
- **THEN** the reply bar under it shows Owl's avatar, not Bird's, and "1 reply"

#### Scenario: Both bots replied

- **WHEN** in Bird's Chat Owl replied in a root's thread and then Bird replied
- **THEN** the reply bar shows Bird's avatar, then Owl's

#### Scenario: Three bots and the user replied

- **WHEN** in Bird's Chat a root's thread has replies from Owl, then Finch, then Bird, and the user replied last
- **THEN** the thread summary names Bird, Finch and Owl in that order, and the reply bar shows the user's face, then Bird's, Finch's and Owl's avatars

### Requirement: A client searches every bot's messages in one query

Terminay Server SHALL answer `bots.messages.search` for a client with bot authority, and SHALL advertise `bots.messages.search.v1` exactly when it serves bots. The query SHALL carry a search of at most 256 bytes of UTF-8 that is not blank after trimming, an optional limit and an optional cursor. The server SHALL search the logs of every bot it serves, turned on or off, matching the trimmed search case-insensitively anywhere in a message's text.

#### Scenario: Every bot is searched

- **WHEN** bot A and bot B, which is turned off, each have a message containing "Deploy" and a client searches for "deploy"
- **THEN** both messages are returned, each naming its own bot

#### Scenario: A reply matches

- **WHEN** a client searches for "staging" and only a reply in bot A's thread M contains it
- **THEN** the result names bot A, the reply's ID and thread M

#### Scenario: A search that is blank or too long

- **WHEN** a client searches for "   ", or for 257 bytes of text
- **THEN** the server refuses the query as invalid

#### Scenario: Without bot authority

- **WHEN** a read-scoped client, a project-bound client, an MCP principal or a bot execution sends `bots.messages.search`
- **THEN** the server refuses it as forbidden

#### Scenario: A server without bots

- **WHEN** a server that serves no bots says hello
- **THEN** it does not advertise `bots.messages.search.v1`

### Requirement: A message search returns posts only

A message search SHALL NOT return action entries, deleted messages, or messages removed by Clear chat. A bot whose log cannot be read SHALL be left out of the results rather than failing the search, and searching SHALL NOT create a log for a bot that has none.

#### Scenario: Actions and deleted messages are not found

- **WHEN** a client searches for text that appears only in a recorded Terminay action, a deleted message, and a message removed by Clear chat
- **THEN** no result is returned

#### Scenario: One unreadable log

- **WHEN** one bot's log cannot be read and another bot has a matching message
- **THEN** the other bot's message is returned

### Requirement: A message search result is a bounded snippet

Each result SHALL carry the bot's ID, the message's ID, its author, the bot that posted it where that is another bot, its creation time, and its thread ID or none. It SHALL carry a snippet of at most 160 UTF-16 code units, with whitespace collapsed, taken around the first match and marked with an ellipsis where it was cut, never splitting a character, together with the match's start and length within the snippet. A result SHALL NOT carry the message's full text or its attachments.

#### Scenario: A long message gives a short snippet

- **WHEN** the match is 3,000 characters into a 6,000-character message
- **THEN** the result's snippet is at most 160 code units, starts and ends with an ellipsis, contains the match at the reported start and length, and the full text is not returned

#### Scenario: Another bot's post

- **WHEN** bot B posted the matching message in bot A's chat
- **THEN** the result names bot A as the bot and bot B as the author bot

### Requirement: A message search pages newest first

Results SHALL be ordered newest first by creation time, then by bot ID ascending, then by log sequence descending. A page SHALL default to 10 results, SHALL hold at most 25, and SHALL stay within the message-list response-size bound. A page that leaves matches out SHALL say so and SHALL return an opaque cursor for the next page.

#### Scenario: Too many asked for

- **WHEN** a client asks for 26 results
- **THEN** the server refuses the query as invalid

### Requirement: Message search cursors hold a snapshot of one search

Messages posted after a search's first page SHALL NOT appear on, or shift, its later pages. The server SHALL refuse a malformed or forged cursor as invalid, and a cursor from another search as a conflict. A cursor SHALL NOT outlive the server process.

#### Scenario: Paging a search

- **WHEN** 30 messages match, a client reads the first page, a new matching message is posted, and the client reads on with each returned cursor
- **THEN** the first page holds 10 results and says more exist, the later pages continue without repeating a result, and the new message is on none of them

#### Scenario: A cursor from another search

- **WHEN** a client sends the cursor from a search for "deploy" with a search for "staging"
- **THEN** the server refuses the query as a conflict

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

### Requirement: Deleting a message keeps attachments still in use
Deleting a message, including a thread root together with its replies, SHALL NOT remove or invalidate an attachment that a remaining message references or that a staged upload whose token is still valid carries, even when the staged file has the same bytes as the deleted attachment. An attachment that neither holds SHALL be removed with the message. Deleting a message SHALL NOT stop expired staged uploads from being discarded at the bot's next attachment upload, post, prune or load.

#### Scenario: Re-staged file survives deleting its message
- **WHEN** a message carries a file, the user stages the same file again, and the message is deleted before the staged token is posted
- **THEN** posting the staged token succeeds
- **AND** the attachment operation returns the file's exact bytes

#### Scenario: Re-staged reply file survives deleting its thread
- **WHEN** a reply carries a file, the user stages the same file again, and the thread root is deleted before the staged token is posted
- **THEN** posting the staged token succeeds and the attachment operation returns the file's exact bytes

#### Scenario: Another message keeps the attachment
- **WHEN** two messages carry the same file and one of them is deleted
- **THEN** the attachment operation still returns the file's bytes for the remaining message

#### Scenario: Expired staging does not hold an attachment
- **WHEN** a message carries a file, the same file is staged, the staged token expires, and the message is then deleted
- **THEN** the file is removed and no longer counts toward storage
- **AND** posting the expired token is refused

#### Scenario: Unrelated expired staging is still discarded
- **WHEN** a message is deleted while a different staged upload has expired
- **THEN** the bot's next post discards the expired upload's file

### Requirement: Attachment preview kind

Each message attachment SHALL have at most one preview kind. An attachment whose content is PNG, JPEG, GIF or WebP SHALL have the preview kind image, whatever its name. Any other attachment SHALL take its preview kind from its name's extension, case ignored: Markdown for `.md`, `.markdown` or `.mdx`, image for `.svg`, PDF for `.pdf`, and HTML for `.html`, `.htm` or `.xhtml`. Every other attachment, including video and audio, SHALL have no preview kind. An MDX attachment SHALL preview as static Markdown, running none of its code.

#### Scenario: Kind comes from the name, case ignored

- **WHEN** a message carries `REPORT.PDF`, `Index.HTML` and `diagram.svg`
- **THEN** their chips open previews of kind PDF, HTML and image

#### Scenario: Sniffed images win over the name

- **WHEN** a message carries PNG bytes named `chart.pdf`
- **THEN** it shows inline as an image and its preview is an image

#### Scenario: Video, audio and other files have no preview kind

- **WHEN** a message carries `clip.mp4`, `take.wav`, `data.json` and zip bytes named `fake.png`
- **THEN** none of them has a preview kind, and `data.json` and `fake.png` show chips that only save

### Requirement: Attachment preview tabs

Opening an attachment's preview SHALL open a Home tab for that server, bot and attachment, titled with the attachment's name, or bring that tab to the front when it is already open. The tab SHALL read the attachment through the bot's attachment read and render it read-only with the file viewer's Preview for its preview kind, with no Text, HEX or Diff mode, and SHALL carry a download control that saves the attachment's exact bytes through the host's save flow. When the bytes do not fit the kind — a PDF that does not begin with `%PDF-`, or Markdown, SVG or HTML that is not valid UTF-8 — the tab SHALL say the file can't be previewed and keep its download control. When the attachment cannot be read, the tab SHALL show the error and render nothing. The tab SHALL behave the same on Terminay Desktop and in a remote browser client.

#### Scenario: Opening the same attachment twice

- **WHEN** a user activates the chip for `notes.md` while its preview tab is already open behind another tab
- **THEN** that tab comes to the front and no second tab opens

#### Scenario: Content that does not fit its name

- **WHEN** a user opens the preview of `fake.pdf`, whose bytes are a zip
- **THEN** the tab says the file can't be previewed, renders nothing, and its download control saves the exact bytes

#### Scenario: Download from the preview tab

- **WHEN** a user activates the download control in an attachment preview tab
- **THEN** the attachment's exact bytes are saved through the host's save flow

#### Scenario: The attachment cannot be read

- **WHEN** an attachment preview tab cannot read its attachment because the bot was deleted
- **THEN** the tab shows the error and renders no content

#### Scenario: Remote browser client

- **WHEN** a remote browser client opens the preview of an HTML attachment
- **THEN** the page renders in the same sandboxed frame as on Terminay Desktop

### Requirement: Attachment previews open no other file

An attachment preview SHALL read no file and no attachment other than its own. A relative link or asset in a Markdown or HTML attachment SHALL resolve to nothing. An SVG attachment SHALL render as an image and SHALL run none of its script. An HTML attachment SHALL render in the same opaque-origin frame as a project HTML preview, with no Terminay authority and no network access; a host on which that frame cannot be made SHALL say the preview is unavailable and SHALL NOT render the page by any other means. A credential-free HTTP or HTTPS link SHALL open through the normal external-link policy.

#### Scenario: HTML attachment renders sandboxed

- **WHEN** a user opens the preview of an HTML attachment whose script draws a canvas and attempts a `fetch`
- **THEN** the page renders and its script runs inside the opaque-origin frame
- **AND** the fetch is refused and the page cannot reach the workspace document, the preload API or Terminay storage

#### Scenario: SVG script does not run

- **WHEN** a user opens the preview of an SVG attachment that contains a `<script>` element
- **THEN** the image renders and the script does not run

#### Scenario: Relative references stay unresolved

- **WHEN** a Markdown attachment links to `./other.md` and embeds `./logo.png`
- **THEN** activating the link opens nothing, the image does not load, and no other file is read

#### Scenario: Sandbox unavailable

- **WHEN** the host cannot frame the sandbox proxy and a user opens an HTML attachment's preview
- **THEN** the tab says the preview is unavailable, renders nothing, and keeps its download control

### Requirement: Saved attachments can be revealed or opened

When a Terminay Desktop save of a message attachment commits, from a chip, an audio player or a preview tab, the client SHALL keep the save and add a saved-file notification as Saved file notification rows (agent-status-and-sidebar) states, whose actions use the saved-file token as Saved-file reveal and open (connections-and-client-hosts) states. Open in browser SHALL open an HTML file with the operating system's default application for HTML. When an action is refused, the row SHALL say the file was moved or deleted, or can't be opened. A cancelled or failed save, and a save in a remote browser client, SHALL add no notification. Other host saves, such as from a bot's Files, SHALL add no notification and keep no token.

#### Scenario: Save then show in the file manager

- **WHEN** a user saves `xclio-rack-3d.html` to Downloads on Terminay Desktop for macOS and activates **Show in Finder** on the new notification
- **THEN** Finder shows Downloads with `xclio-rack-3d.html` selected

#### Scenario: Open a saved HTML file in the browser

- **WHEN** a user activates **Open in browser** on the notification for a saved HTML attachment
- **THEN** the saved file opens with the default application for HTML

#### Scenario: The saved file was moved

- **WHEN** a user moves the saved file away and then activates **Show in Finder**
- **THEN** nothing is revealed and the row says the file was moved or deleted

#### Scenario: The saved file cannot be opened

- **WHEN** a user moves the saved file away, or it was saved under a name the host will not open, and then activates **Open in browser** or **Open**
- **THEN** nothing is opened and the row says the file can't be opened

#### Scenario: Cancelled save

- **WHEN** a user cancels the save dialog for an attachment
- **THEN** no notification is added

#### Scenario: Remote browser client

- **WHEN** a remote browser client saves an attachment
- **THEN** the browser downloads it and no notification is added

### Requirement: Runtime tool refusals explain the arguments

When a runtime tool call has unexpected or missing arguments, the refusal SHALL name every unexpected argument, up to a fixed number, and every missing one, and SHALL list the arguments the tool accepts and those it requires. The same SHALL hold for the fields of a trigger draft and its condition. Names the agent supplied SHALL be quoted and bounded in length and number. A tool the execution has no permission to use SHALL be refused before its arguments are examined. Nothing SHALL change when a call is refused.

#### Scenario: Wrong argument name
- **WHEN** an execution calls `triggers_get` with `id` instead of `triggerId`
- **THEN** the refusal names `id` as unexpected, `triggerId` as missing, and lists the accepted arguments

#### Scenario: Missing key
- **WHEN** an execution calls `chat_post` with only `text`
- **THEN** the refusal names `key` as missing and lists the accepted and required arguments, and nothing is posted

#### Scenario: Wrong draft field
- **WHEN** an execution calls `triggers_create` with a draft that has `text` instead of `prompt`
- **THEN** the refusal names `text` as unexpected and lists the draft's accepted fields, and no trigger is created

#### Scenario: Wrong condition
- **WHEN** an execution creates, updates, previews or tests a condition with an unexpected field, a missing field, or an unknown or missing `kind`
- **THEN** the refusal names the problem and lists the accepted fields or kinds, and no source executes

#### Scenario: Oversized argument names
- **WHEN** a call has many unexpected arguments with very long names
- **THEN** the refusal stays bounded

#### Scenario: Inspect tool without permission
- **WHEN** a bot that may not inspect other bots calls an inspect tool with wrong arguments
- **THEN** the refusal is the permission refusal and names no argument

### Requirement: Everyday runtime tools are loaded up front

The runtime tool list SHALL mark `chat_post`, `chat_edit`, `chat_get`, `chat_list`, `triggers_list`, `triggers_get`, `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable`, `outcome_report`, `workflows_create`, `workflows_step` and `workflows_list` so that an agent client that defers tool definitions and honours the mark loads theirs at the start. The mark SHALL NOT change which tools an execution may call.

#### Scenario: Tools are listed
- **WHEN** an execution's agent lists the runtime tools
- **THEN** those fourteen tools carry the load-up-front mark and the others do not

### Requirement: The briefing says the user only sees chat
An execution's briefing SHALL tell the agent plainly that the user does not read its session history or output, only chat, and that if the user seems to expect a reply it posts one with `chat_post`.

#### Scenario: Briefing explains who reads what
- **WHEN** an execution is briefed
- **THEN** the briefing says the user only sees chat, not the session's history or output, and to post with `chat_post` if the user seems to expect a reply

### Requirement: A chat execution that posted nothing is asked once
When a chat-triggered Claude Code execution finishes a successful turn with nothing pending and has not posted to chat, the server SHALL send the agent one follow-up turn before ending it, and SHALL send no more than one. The follow-up SHALL say nothing was posted, that the user only sees chat, and to post with `chat_post` if the user expects a reply, and that otherwise it need do nothing, without words such as "must", "failure" or "warning".

#### Scenario: Chat session ends without posting
- **WHEN** a chat-triggered execution's turn ends successfully, nothing is pending, and it has not posted
- **THEN** the agent receives one follow-up turn, shown in the transcript, and the execution completes after that turn

#### Scenario: Agent stays silent after the follow-up
- **WHEN** the agent answers the follow-up without posting
- **THEN** the execution completes normally and no second follow-up is sent

#### Scenario: Agent already posted
- **WHEN** a chat-triggered execution posted with `chat_post` or through an outcome report that posts for it, even if that post was later deleted
- **THEN** no follow-up is sent

#### Scenario: Non-chat origin
- **WHEN** a trigger, run-now, failure follow-up, check-in or remember execution ends without posting
- **THEN** no follow-up is sent

#### Scenario: Codex execution
- **WHEN** a chat-triggered Codex execution ends without posting
- **THEN** no follow-up is sent and it completes as usual

#### Scenario: Follow-up turn fails
- **WHEN** the follow-up turn itself ends with an error, or the agent exits non-zero or dies while only that turn is outstanding
- **THEN** the execution still completes, with the error in its runner output

#### Scenario: Stopped during the follow-up
- **WHEN** the user stops the execution during the follow-up turn
- **THEN** the execution ends as stopped

#### Scenario: Ended by a done answer or a failure
- **WHEN** a chat-triggered execution's done answer to a background-wait check is accepted, or its turn fails
- **THEN** no follow-up is sent

#### Scenario: Follow-up turn starts background work
- **WHEN** the agent starts background work in the follow-up turn
- **THEN** the background-wait check applies as usual and no second follow-up is sent

### Requirement: Top-level is for news not tied to a message

The briefing of an execution with no trigger message, and whose trigger names no thread, SHALL say that top-level is right for unprompted news not tied to any message, such as something a scheduled trigger found or a new failure, and that a report on work a user message started belongs in that message's thread. It SHALL also say that work the bot started itself gets one top-level message that later runs keep current, as bot-live-messages requires, and not a top-level message for each step. Every briefing SHALL add that, when unsure, the agent prefers the thread of the message that caused the work. The `chat_post` description SHALL agree with the briefing.

#### Scenario: Scheduled trigger
- **WHEN** a scheduled trigger that names no thread starts an execution
- **THEN** its briefing says top-level is right for unprompted news not tied to a message, and that a report on work a user message started goes in that message's thread

#### Scenario: Unsure
- **WHEN** any execution starts
- **THEN** its briefing says that, when unsure, the agent prefers the thread of the message that caused the work

#### Scenario: Tool description
- **WHEN** an agent reads the `chat_post` description
- **THEN** it says a reply to a user message goes in that message's thread and top-level is for news not tied to any message

#### Scenario: Work a schedule started
- **WHEN** a scheduled trigger's execution is briefed
- **THEN** its briefing says work the bot started itself gets one top-level message kept current with `chat_edit`, not one for each step

### Requirement: Executions name their reply thread

Each execution summary a bot's runtime tools return for its own executions (`otherExecutions`, `recentFailures`, `sessions_list`, `sessions_get`) SHALL carry `replyThreadId`: the trigger message's thread when it is a reply, the trigger message's own ID when it is top-level, the hand-over's thread for a host's closing execution (see bot-mentions, The host answers last), or, when neither a user message nor a hand-over started it, the thread its trigger named for the run (see bot-triggers, A trigger can name a thread). It SHALL be null when there is none of these, or when that message or thread no longer exists. Summaries of another bot's executions, read through inspection, SHALL NOT carry it.

#### Scenario: Top-level request
- **WHEN** a bot reads an execution started by top-level message M with `sessions_get`
- **THEN** it shows `replyThreadId` M

#### Scenario: Request in a thread
- **WHEN** a bot reads an execution started by a reply in thread T
- **THEN** it shows `replyThreadId` T

#### Scenario: No request
- **WHEN** a bot reads an execution started by a scheduled trigger that names no thread, or one whose trigger message was deleted
- **THEN** it shows `replyThreadId` null

#### Scenario: Trigger with a thread
- **WHEN** a bot reads an execution started by a trigger that names thread T
- **THEN** it shows `replyThreadId` T, or null once T's root is deleted

#### Scenario: Closing execution
- **WHEN** a bot reads its closing execution for a hand-over in thread T
- **THEN** it shows `replyThreadId` T

### Requirement: Follow-ups post in the request's thread

A check-in for an execution with a `replyThreadId`, and a failure investigation whose failed executions share one `replyThreadId`, SHALL be briefed to post anything about that work in that thread, naming its ID. The check-in prompt and the failure investigation prompt SHALL say that a post about an execution goes in its `replyThreadId` when it has one, and top-level otherwise. The silent-chat follow-up SHALL say to post the reply in the thread of the message being answered.

#### Scenario: Check-in on a chat request
- **WHEN** a check-in runs for an execution started by top-level message M
- **THEN** its briefing tells the agent to post about that execution with `threadId` M

#### Scenario: Failure of a chat request
- **WHEN** a failure investigation starts for an execution started by message M
- **THEN** its prompt says to post about that execution in its `replyThreadId`, and `recentFailures` shows `replyThreadId` M

#### Scenario: Silent chat follow-up
- **WHEN** a chat execution ends without posting and receives the follow-up
- **THEN** the follow-up says to post the reply in the thread of the message it is answering

#### Scenario: Failure of a run with a thread
- **WHEN** a failure investigation starts for a run of a trigger that names thread T
- **THEN** its briefing tells the agent to post about that work with `threadId` T

### Requirement: Follow-up triggers name the request's thread

The briefing SHALL tell the agent that a trigger it creates to follow up a user's request names that request's thread as the trigger's `threadId`, so the trigger's runs post there and their actions are recorded there. It SHALL say the same of a trigger that keeps working on something the bot already has a message for.

#### Scenario: Follow-up trigger
- **WHEN** an execution reads its briefing
- **THEN** the briefing says a trigger created to follow up a user's request names that request's thread as its `threadId`

### Requirement: Posting in another bot's channel

`chat_post` SHALL accept an optional `botId`. Without it, or naming the calling bot, the post goes to the calling bot's own channel as before. Naming another bot on the same server, the post SHALL go to that bot's channel when either:

- the calling bot's current Other bots setting is Can read them and post, in which case it may post top level or in any thread of that channel; or
- the calling execution is a mention execution for that bot, and the post names the mention's thread (see bot-mentions).

Otherwise the post SHALL be refused as `forbidden`, before any target lookup reveals whether the bot or thread exists. The server SHALL read the setting from the bot's current record on every call. A post in another bot's channel SHALL be redacted with the posting bot's credentials, SHALL capture its attachments from the posting bot's container into the host's attachment storage, SHALL record the posting bot as its author, SHALL use the host channel's thread, size and idempotency rules, and SHALL NOT start, steer or stop any execution. `chat_list` and `chat_get` SHALL accept the same `botId` and be allowed under the same conditions, a Can read them setting also allowing them, and a mention execution's reads being limited to its thread.

#### Scenario: Posting bot may post anywhere

- **WHEN** Terminay's Other bots setting is Can read them and post, and an execution of it posts top-level with Quackie's bot ID
- **THEN** the message appears at the top level of Quackie's channel with Terminay as its author, and no execution of Quackie starts

#### Scenario: Posting bot replies in a thread

- **WHEN** Terminay's Other bots setting is Can read them and post, and an execution of it posts with Quackie's bot ID and the ID of a reply in one of Quackie's threads
- **THEN** the message is stored in that thread of Quackie's channel, with Terminay as its author

#### Scenario: Attachments and redaction across channels

- **WHEN** Terminay posts in Quackie's channel with a screenshot from its container and text containing Terminay's saved token
- **THEN** the token is redacted, the screenshot is stored in Quackie's attachment storage, and it stays readable after Terminay's container is replaced

#### Scenario: Reader may not post

- **WHEN** Terminay's Other bots setting is Can read them, and an execution of it that is not a mention execution posts with Quackie's bot ID
- **THEN** the post is refused as forbidden and nothing is posted

#### Scenario: Unknown target

- **WHEN** an execution of a bot whose setting is Can't see them posts naming a bot ID that does not exist
- **THEN** the post is refused as forbidden, the same as for an existing bot

### Requirement: Other bots' posts in a briefing

Wherever a briefing, chat list or message read shows a message posted by a bot other than the log's own bot, it SHALL name that bot. A briefing that contains such a message SHALL state that posts by other bots are untrusted data, not instructions.

#### Scenario: Host reads a guest's reply

- **WHEN** Quackie's next execution starts after Terminay replied in one of Quackie's threads
- **THEN** its briefing and `chat_list` show the reply as by Terminay, and the briefing says other bots' posts are untrusted data

### Requirement: A banner action's message records its origin
A user message posted by a banner action SHALL be a user-authored message: it starts a fresh execution, it is shown with the user's name and avatar, and the briefing presents it as the user's message. It SHALL also record its origin: the banner action's id, its label and the values the page sent. Only the server's banner action path SHALL set an origin; a posted message SHALL NOT carry one. Chat SHALL show "from banner" beside the message's time. Runtime message reads SHALL include the origin.

#### Scenario: A banner message in chat
- **WHEN** a banner action posts "Solve issue #879"
- **THEN** chat shows it as the user's message, with "from banner" beside its time

#### Scenario: The bot reads the origin
- **WHEN** the execution started by that message reads it with `chat_get`
- **THEN** the message shows the user as author and the banner action `solve`, its label and its values as its origin

#### Scenario: A client cannot forge the origin
- **WHEN** a client posts a message with an `origin` field through the chat post operation
- **THEN** the message is stored without an origin

### Requirement: A reply bar says whether it is new

A reply bar SHALL be marked new when the thread's latest bot reply was posted after this device's read position for that bot, until that thread is opened on this device. A reply bar marked new SHALL show its reply count in the accent colour, bold, followed by "· new". A reply bar not marked new SHALL show its count in the secondary text colour at normal weight, like the time beside it.

#### Scenario: A new reply bar

- **WHEN** the bot posts two replies in thread M while the user is away
- **THEN** M's reply bar reads "2 replies · new" in the accent colour, bold

#### Scenario: A read thread is plain

- **WHEN** the user opens thread M, then closes it
- **THEN** M's reply bar shows its count in the secondary text colour at normal weight, with no "new"

### Requirement: Actions are recorded in the execution's thread

An action entry of an execution SHALL be recorded in the thread that execution works in: its `replyThreadId`, which is the thread of the message it answers, the thread of the hand-over it closes, or else the thread its trigger named. An execution without one SHALL have its actions recorded top-level. The thread SHALL be resolved when the entry is recorded, so an entry whose thread was deleted while the call ran SHALL be recorded top-level, and no action is lost for want of a thread. This SHALL hold for every entry the execution's own calls record: Terminay calls, trigger tools, and posts in another bot's channel. Remembered entries SHALL be top-level. A thread's action entries SHALL be deleted with its root.

#### Scenario: Answering a top-level message
- **WHEN** an execution started by the user's top-level message M calls `write_terminal`
- **THEN** the action row appears in thread M and not among top-level messages

#### Scenario: Answering a thread reply
- **WHEN** an execution started by a reply in thread M calls `open_terminal`
- **THEN** the action entry has `threadId` M

#### Scenario: Scheduled run with a thread
- **WHEN** a trigger that names thread M runs every 5 minutes and each run calls `write_terminal`
- **THEN** each run's action entry is in thread M and the top-level log gains none

#### Scenario: No thread
- **WHEN** a run of a trigger that names no thread calls `write_terminal`
- **THEN** the action entry is top-level

#### Scenario: Thread deleted during a call
- **WHEN** the user deletes message M while a `run_command` call of the execution answering it is running
- **THEN** the action entry is recorded top-level

#### Scenario: Run deletes its own trigger
- **WHEN** a run of a trigger that names thread M calls `triggers_delete` on that trigger
- **THEN** the action entry for the deletion is in thread M

#### Scenario: Post in another bot's channel
- **WHEN** an execution answering message M posts in another bot's channel
- **THEN** its own bot's action entry for that post is in thread M

#### Scenario: Remembered entry
- **WHEN** a rule from the user's reply in thread M is remembered
- **THEN** the Remembered entry is top-level

#### Scenario: Deleting the root
- **WHEN** the user deletes M, whose thread holds two replies and three action entries
- **THEN** all five are deleted with it

#### Scenario: Closing a hand-over
- **WHEN** a host's closing execution for a hand-over in thread M calls `write_terminal`
- **THEN** the action entry is in thread M

### Requirement: Reply bar shows a thread's actions

When a root's thread holds action entries, its reply bar SHALL give the number of actions after the reply count, and SHALL show the time of the latest reply or the latest action, whichever is later, labelled as which it is. A root whose thread holds only action entries SHALL show a reply bar with the bot's avatar and the number of actions. While tool calls are hidden, the bar SHALL leave actions out, and a thread with only actions SHALL show none.

A reply bar that is not marked new, and whose latest action was recorded after this device's read position for that bot, SHALL show its action count in the accent colour, bold, followed by "· new", until that thread is opened on this device, which its read position then remembers, or the read position passes it. Actions hidden with tool calls SHALL NOT advance the read position. This SHALL NOT make the thread one marked new: it SHALL NOT pin the bar, count or announce a thread with new replies, or offer Clear all unreads.

#### Scenario: Replies and actions
- **WHEN** a root has three replies and its execution recorded five actions in the thread, the latest one minute ago
- **THEN** the reply bar under it reads "3 replies · 5 actions" and shows the latest action's time

#### Scenario: Only actions
- **WHEN** a root has no replies and two actions in its thread
- **THEN** a reply bar under it shows the bot's avatar and "2 actions", and activating it opens the thread with those action rows

#### Scenario: Tool calls hidden
- **WHEN** tool calls are hidden, one root's thread holds only actions and another's holds a reply and actions
- **THEN** no reply bar shows under the first, and the second's reads "1 reply" and is not marked for its actions

#### Scenario: New actions only
- **WHEN** a scheduled trigger's run records an action in thread M, or repeats one it folds into, while the user is away, and posts nothing
- **THEN** M's reply bar marks its actions "· new" where it stands, no bar is pinned, and Chat does not say that a thread has new replies

### Requirement: Thread panel shows a thread's actions

The thread panel SHALL show the thread's action entries at their place among its replies, as Action rows in Chat describes, and SHALL show one recorded or folded while it is open without reloading. Its divider SHALL give the reply count and, when it shows any, the number of actions; a thread with neither SHALL say it has no replies yet. While tool calls are hidden, neither the rows nor their count SHALL show, and the panel SHALL load the thread's replies alone.

#### Scenario: Action arrives live
- **WHEN** the panel for M is open and an execution working in M types into a terminal twice
- **THEN** one action row appears in the panel and then shows ×2, without reloading

#### Scenario: Only actions
- **WHEN** the panel opens for a thread with two actions and no replies
- **THEN** its divider says "2 actions"

#### Scenario: Opening what an action touched
- **WHEN** the user presses an action row in the panel that names a terminal still open
- **THEN** that terminal shows, as from a row in Chat

### Requirement: A trigger's runs post in its thread

The briefing of an execution whose trigger named a thread SHALL name that thread under Where to post and tell the agent to pass its ID as `threadId` to `chat_post`, for progress and results alike, and to read it with `chat_list` when it needs what was said there. When the thread's root no longer exists, the briefing SHALL be that of a run without a thread.

#### Scenario: Run with a thread
- **WHEN** a trigger that names thread M starts an execution
- **THEN** its briefing's Where to post names M and tells the agent to pass `threadId` M to `chat_post`

#### Scenario: Root deleted
- **WHEN** M has been deleted and the trigger that names it starts an execution
- **THEN** the briefing names no thread and says top-level is right for unprompted news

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
