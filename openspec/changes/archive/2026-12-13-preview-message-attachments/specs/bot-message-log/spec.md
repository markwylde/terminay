## MODIFIED Requirements

### Requirement: Communication UI

Chat SHALL show the bot's shared message log with paginated history, explicit pending/failure states, message controls and inline durable attachments. Each message SHALL show its own author avatar, author name and the time it was posted, so consecutive messages from one author remain distinct. Session selection SHALL open execution details without changing chat history. Raw thoughts, provider output and provider-reported tool use SHALL remain in execution details; the only tool use Chat shows is the action entries the server records (see Terminay actions in the message log). New chat and conversation continuation SHALL not define ordinary messaging behavior. Schedules and events SHALL start fresh executions with the same runtime tools and communication log.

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

## ADDED Requirements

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
