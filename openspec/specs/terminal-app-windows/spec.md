# terminal-app-windows Specification

## Purpose
App windows are small interactive views that an agent, or a connected MCP server's tool, shows over the terminal that asked for them. Each belongs to one terminal session and is presented, moved, minimised, and closed in that terminal's pane.

## Requirements

### Requirement: A window is presented only over its own terminal

A client SHALL present a window only while the terminal that owns it is shown: its project is the one in front and its terminal's pane is the presented pane of its group. While its terminal is not shown, a window SHALL NOT be visible, SHALL NOT receive pointer or keyboard input, and SHALL NOT cover any part of another terminal, another project, Home, or the workspace chrome. A terminal in a project that is not in front SHALL be treated as not shown whatever size its pane has in the layout. A window SHALL be positioned from its own terminal's pane and from no other.

#### Scenario: A window arrives while another project is in front

- **WHEN** a terminal in project A opens a window while the user is viewing project B
- **THEN** no window is visible over project B, and project A's tab badge and that terminal's tab badge pulse

#### Scenario: Returning to the project that asked

- **WHEN** the user then switches to project A with that terminal presented
- **THEN** the window is visible at its place over that terminal's pane and the badges stop pulsing

#### Scenario: Switching away from a project with an open window

- **WHEN** the user has an open window over a terminal in project A and switches to project B or to Home
- **THEN** the window is no longer visible and does not intercept clicks in what is now in front

#### Scenario: Two projects each have a window

- **WHEN** a terminal in project A and a terminal in project B each have an open window and the user views project B
- **THEN** only project B's window is visible

### Requirement: Windows belong to one terminal session

An app window SHALL belong to exactly one terminal session: the session whose MCP capability made the call that opened it. The server SHALL own every window record, holding its identity, title, source, content, the tool input and result it was opened with, and whether it is open or minimised. A window SHALL be reachable only through its owning session and SHALL NEVER be listed, shown, or addressed from another terminal, project, or server. A session SHALL hold at most eight windows; opening another SHALL fail with a bounded error and change nothing. A window SHALL end when the user closes it, when the agent closes it, or when its session ends, and SHALL last exactly as long as its session does, across server restarts included.

#### Scenario: Window opened by an agent in Terminal 1

- **WHEN** an agent in Terminal 1 opens a window
- **THEN** the window appears in Terminal 1's pane and in no other terminal's pane

#### Scenario: Another terminal names the window

- **WHEN** a call from Terminal 2 names a window that belongs to Terminal 1
- **THEN** the call fails as though the window does not exist and Terminal 1's window is unchanged

#### Scenario: Ninth window

- **WHEN** a session that holds eight windows opens another
- **THEN** the call fails with a bounded error and the eight windows are unchanged

#### Scenario: Terminal closed

- **WHEN** a terminal session that owns windows ends
- **THEN** its windows end with it

### Requirement: Open window placement

An open window SHALL float above its terminal's pane without changing the terminal's size. On a pane at least 560 CSS pixels wide it SHALL, until the user moves or resizes it, be 440 pixels wide, sit at the bottom-left of the pane, and take the height of its content, capped at 60% of the pane's height; taller content SHALL scroll inside the window. On a narrower pane it SHALL be a sheet spanning the pane's width at the bottom edge, under the same height cap. A window SHALL have a title bar showing its title and its source, with controls to minimise it, make it fill the pane, and close it. A window's surface SHALL be opaque whatever the terminal's theme background is, so that nothing behind it shows through. Where the pane shows rows of its own under the terminal, such as the software keyboard's accessory row, a window SHALL end above them, including while it fills the pane. On a touch device, the window's title-bar controls SHALL NOT move the keyboard focus, so that using them neither raises nor dismisses the software keyboard.

#### Scenario: Short content on a desktop pane

- **WHEN** a window whose content is 240 pixels tall opens in a pane 700 pixels tall and 1250 pixels wide
- **THEN** it appears at the bottom-left, 440 pixels wide, sized to its content, and the terminal keeps its rows and columns

#### Scenario: Tall content

- **WHEN** a window's content is taller than 60% of the pane
- **THEN** the window is 60% of the pane's height and its content scrolls inside it

#### Scenario: Phone-width pane

- **WHEN** a window opens in a pane 390 pixels wide
- **THEN** it is a sheet spanning the pane's width at the bottom edge with touch-sized title-bar controls

#### Scenario: Sheet while the keyboard accessory row is shown

- **WHEN** a window is open as a sheet on a phone and the terminal's keyboard accessory row is shown
- **THEN** the sheet's bottom edge is the accessory row's top edge and the row stays fully usable

#### Scenario: Translucent terminal theme

- **WHEN** a window opens over a terminal whose theme background is translucent
- **THEN** no terminal output is visible through the window's title bar or body

#### Scenario: Fill the pane

- **WHEN** the user chooses the fill control on an open window
- **THEN** the window covers the whole pane until the user restores or minimises it

### Requirement: One open window per terminal

A terminal SHALL have at most one open window at a time. Opening or restoring a window SHALL minimise every other window of that terminal. A newly created window SHALL start open.

#### Scenario: Second window opens

- **WHEN** a terminal has one open window and a second window is created
- **THEN** the second is open and the first is minimised

#### Scenario: Restoring a minimised window

- **WHEN** the user restores a minimised window while another is open
- **THEN** the restored window is open and the other is minimised

### Requirement: A floating window is moved and resized by the user

On a pane at least 560 CSS pixels wide, the user SHALL be able to move an open window by dragging its title bar and to resize it by dragging any of its edges or corners. A window SHALL stay within its terminal's pane: its title bar SHALL remain inside the pane and above the rail, with at least the left 160 pixels of the title bar visible, while its body MAY extend past the pane's right and bottom edges, where it SHALL be cut off at the pane's edge and SHALL NOT cover anything outside the pane. A resized window SHALL be at least 220 pixels wide with a body at least 80 pixels tall, SHALL keep the size it was given whatever the height of its content, and its view SHALL be told that size; content that does not fit SHALL scroll inside the window. A window that has been moved but not resized SHALL keep taking the height of its content. A window's position and size SHALL be a preference of the client that set them, SHALL be kept while the window is minimised or fills the pane, and SHALL NOT change the terminal's size. A sheet on a narrower pane and a window that fills the pane SHALL NOT be movable or resizable.

#### Scenario: Dragging a window by its title bar

- **WHEN** the user drags an open window's title bar 200 pixels right and 150 pixels up
- **THEN** the window moves by that much and keeps its size

#### Scenario: Dragging a window towards the outside of its pane

- **WHEN** the user drags an open window past the pane's bottom-right corner
- **THEN** its title bar stops inside the pane, its body is cut off at the pane's edge, and nothing outside the pane is covered

#### Scenario: Resizing a window

- **WHEN** the user drags the bottom-right corner of an open window outwards
- **THEN** the window grows by that much, its top-left corner stays where it was, and its view is told the new width and height

#### Scenario: Minimising a moved window

- **WHEN** the user minimises a window they moved and resized, then restores it
- **THEN** it opens where it was left, at the size it was given

#### Scenario: Phone-width pane

- **WHEN** a window is open as a sheet on a pane 390 pixels wide
- **THEN** it cannot be moved or resized

### Requirement: Minimised windows are edge tabs in a rail

A minimised window SHALL appear as a tab attached to the bottom edge of its terminal's pane, showing the window's title and a control that closes the window without opening it. While a terminal has at least one minimised window, the pane SHALL reserve a rail along its bottom edge that holds the tabs, and the terminal viewport SHALL end above the rail so that no terminal output, cursor, or input surface is covered. While a terminal has no minimised window there SHALL be no rail and the terminal SHALL fill the pane. Tabs SHALL line up from the left in creation order. A tab SHALL be draggable along the bottom edge only, and its position SHALL be a preference of the client that moved it. Activating a tab SHALL restore its window. An open window SHALL sit above the rail. Where the pane shows rows of its own under the terminal, such as the software keyboard's accessory row, the rail and its tabs SHALL sit directly above those rows and SHALL NOT cover them. A tab's surface SHALL be opaque. A tab SHALL be as wide as its title while the tabs fit along the edge. When they do not, they SHALL share the edge, the widest giving way first, so that no tab covers another the user has not dragged.

#### Scenario: Minimising the only window

- **WHEN** the user minimises a terminal's only window
- **THEN** a tab with the window's title appears at the bottom-left, the rail appears, and the terminal ends above the rail

#### Scenario: Minimised window while the keyboard accessory row is shown

- **WHEN** a terminal on a phone has a minimised window and its keyboard accessory row is shown
- **THEN** the tab sits in the rail directly above the accessory row and covers none of its keys

#### Scenario: Closing a window from its tab

- **WHEN** the user activates the close control on a minimised window's tab
- **THEN** the window ends without opening, and its tab is removed

#### Scenario: Restoring the only minimised window

- **WHEN** the user activates the only tab
- **THEN** the window opens, the rail disappears, and the terminal fills the pane

#### Scenario: Dragging a tab

- **WHEN** the user drags a tab
- **THEN** it moves left and right along the bottom edge and does not leave the edge

#### Scenario: Terminal without windows

- **WHEN** a terminal has no windows
- **THEN** its pane has no rail and no tab

#### Scenario: Two long titles on a phone

- **WHEN** a terminal in a pane 390 pixels wide has two minimised windows whose titles are each longer than the pane
- **THEN** both tabs are inside the pane, side by side, with their titles cut and their close controls in view

### Requirement: The rail resize follows the canonical grid rules

Showing or removing the rail SHALL change the terminal viewport's height on that client only. Where that client is the terminal's presentation holder, it SHALL publish the resulting PTY dimensions under the canonical grid rules; where it is a read-only observer, it SHALL scale the canonical grid locally and SHALL submit no resize.

#### Scenario: Holder minimises a window

- **WHEN** the presentation holder minimises a window and the rail appears
- **THEN** the terminal's rows decrease to fit above the rail and the new dimensions are published once

#### Scenario: Observer shows a rail

- **WHEN** a read-only observer's pane shows the rail
- **THEN** it scales the canonical grid locally and submits no resize

### Requirement: Window badges on terminal and project tabs

A terminal tab and its terminal row in the project sidebar's Tabs list SHALL show the same window badge while that terminal has at least one window, with a count when there is more than one. A project tab SHALL show the badge while any of its terminals has a window, with the project's total when there is more than one. When a window is created in a terminal the client is not showing, that terminal's badges and its project's badge SHALL pulse until the user shows that terminal. The workspace status bar SHALL NOT list or control windows.

#### Scenario: Window arrives in a background terminal

- **WHEN** an agent opens a window in Terminal 1 while the user is viewing a terminal in another project
- **THEN** Terminal 1's tab badge and its project's tab badge pulse

#### Scenario: Returning to the terminal

- **WHEN** the user shows Terminal 1
- **THEN** the badges stop pulsing and remain while the window exists

#### Scenario: Last window closed

- **WHEN** a terminal's last window closes
- **THEN** its tab and sidebar row badges disappear, and its project's badge disappears if no other terminal in the project has a window

#### Scenario: Identifying the owner in the project sidebar

- **WHEN** the project sidebar's Tabs list shows two terminal rows and only one terminal owns app windows
- **THEN** only the owning row shows the window badge, with the total when that terminal owns more than one window
- **AND** when a window arrives while another terminal is shown, the owning row's badge pulses until its terminal is shown

### Requirement: Windows survive terminal and project switches

Switching terminal, project, or layout SHALL NOT reload, reset, or resize a window's view. A view SHALL keep its in-page state while its terminal is not shown, and SHALL be exactly as the user left it when the terminal is shown again. Minimising and restoring a window SHALL NOT reload its view.

#### Scenario: Switch away and back

- **WHEN** the user changes a control inside a window, switches to another project, and switches back
- **THEN** the window is in the same open or minimised state and the control holds the changed value

#### Scenario: Minimise and restore

- **WHEN** the user minimises and restores a window that is running a timer
- **THEN** the view was not reloaded and the timer has continued

### Requirement: The view runs on the client that holds control

A window's view SHALL run only on the client that holds the terminal's interactive presentation lease. Every other attached client SHALL show the window's tab and badge and SHALL NOT run the view; where the view mirror is available it SHALL show a live, read-only mirror of the view in the window, and otherwise it SHALL show a notice that the window runs on the controlling device. In both cases the window SHALL offer the terminal's ordinary takeover. When the lease moves to another client, the former holder SHALL tear its views down and the new holder SHALL start each view from the server's record, in the same open or minimised state, with the same content, tool input, and tool result. A mirror SHALL NOT become a running view. When the new holder was showing a mirror of the view, what a person had put into the view SHALL be carried into the view that starts: the values of its text fields, text areas, and selections, which boxes are ticked, and where the page is scrolled. Each value SHALL be put into its control as typing does, so that the page is told of it. The value of a password field SHALL NOT be carried, and state a view keeps only in its own script SHALL NOT be carried.

#### Scenario: Phone takes control

- **WHEN** a window is open on a desktop client and the user takes control of that terminal from a phone
- **THEN** the desktop client stops running the view and shows a mirror of it, and the phone opens the window as a sheet and runs the view from the server's record

#### Scenario: A half-filled form survives a takeover

- **WHEN** a person has typed into a text field, ticked a box, and chosen an option in a view, and a client showing the mirror of that view takes control
- **THEN** the view that starts on that client shows the same text, the box ticked, and the same option chosen, and the page has received the input events for them

#### Scenario: A password is not carried

- **WHEN** a client showing a mirror takes control of a view whose password field has a value
- **THEN** the password field of the view that starts is empty

#### Scenario: Observer activates a tab

- **WHEN** a read-only observer activates a window's tab
- **THEN** the window opens showing the mirror, offers the terminal's takeover, and the view itself does not run on that client until it holds control

#### Scenario: No client attached

- **WHEN** an agent opens a window while no client is attached to the terminal
- **THEN** the server records the window and the next client to hold control shows it open

### Requirement: Sandboxed view isolation

A view SHALL execute in a browser context whose origin is opaque, and therefore cross-origin to Terminay's application origin and to every other view, with no preload bridge, no Node integration, and no access to Terminay application storage, cookies, or the DOM of the workspace. The view document SHALL be nested inside a Terminay-authored sandbox proxy document whose own origin is also opaque, and SHALL carry a content security policy that Terminay constructs. Where a host serves the proxy over HTTP, its response SHALL force the opaque origin itself, so that opening the proxy outside the workspace grants nothing. A view SHALL NOT navigate the workspace, open windows, or start downloads; a link the view asks to open SHALL be opened only by the host, only for `http` and `https` URLs, through the host's ordinary external-link path. The workspace SHALL confirm that the proxy answers before offering app windows, and a host on which it does not SHALL report app windows as unavailable rather than weakening isolation.

#### Scenario: View reads the parent

- **WHEN** a view attempts to read the workspace's DOM, storage, or cookies
- **THEN** the browser's cross-origin rules deny it

#### Scenario: View navigates the top frame

- **WHEN** a view attempts to navigate the workspace or open a popup
- **THEN** the attempt is blocked

#### Scenario: Proxy opened outside the workspace

- **WHEN** the proxy document is opened directly from a host that serves it over HTTP
- **THEN** it runs in an opaque origin and cannot read the application origin's storage or cookies

#### Scenario: Host that cannot frame the proxy

- **WHEN** the proxy document does not answer on a host
- **THEN** app windows are reported unavailable and no view runs on the application origin

### Requirement: View network policy by source

The content security policy of a view SHALL depend on the window's source. An agent-authored view SHALL be allowed to load scripts, styles, images, fonts, and media from, and connect to, any `https` origin. An MCP App view SHALL be allowed only the origins its UI resource declares, and SHALL be allowed none when it declares none. No view SHALL be allowed plugin content. The policy governs what a view loads, fetches, frames, and navigates to. For an MCP App view it SHALL also ask the browser to refuse WebRTC, which `connect-src` does not govern; where a browser does not honour that request, a peer connection remains possible, and the workspace does not claim otherwise.

#### Scenario: Agent-authored view loads a library

- **WHEN** an agent-authored view includes a script from an `https` CDN
- **THEN** the script loads and runs

#### Scenario: MCP App fetches an undeclared origin

- **WHEN** an MCP App view whose resource declares no connect domains calls `fetch` for an external URL
- **THEN** the request is blocked by the view's content security policy

### Requirement: Validated view message contract

The host SHALL accept from a view only the messages of the MCP Apps host contract: the initialise handshake, size reports, log messages, ping, a request to open a link, a request to change display mode, a message for the conversation, a model-context update, and, for an MCP App view, tool calls and resource reads for its own server. A message SHALL be accepted only from the frame of a live view's sandbox proxy. Any other message SHALL be rejected and SHALL invoke no application command. The host SHALL give a view its theme variables, display mode, container dimensions, and platform, and SHALL notify it when they change. The host SHALL tell a view it is being torn down before removing it.

#### Scenario: Unknown method

- **WHEN** a view sends a request with a method outside the contract
- **THEN** it receives a method-not-found error and nothing else happens

#### Scenario: Message from a foreign frame

- **WHEN** a frame that is not a live view posts a contract-shaped message
- **THEN** it is ignored

#### Scenario: Pane becomes narrow

- **WHEN** the pane of an open window becomes narrower than 560 pixels
- **THEN** the view is told its new container dimensions and that the platform is mobile

### Requirement: Agent-authored views need no protocol code

For an agent-authored view the host SHALL perform the initialise handshake and report content size on the view's behalf, SHALL apply the host theme variables to the document, and SHALL provide a small script interface with operations to send a message to the conversation, update model context, open a link, and close the window. A document consisting only of static HTML SHALL display at its content height with no script.

#### Scenario: Static hello world

- **WHEN** an agent shows a window whose HTML is a heading and a paragraph with no script
- **THEN** the window opens at the height of that content

#### Scenario: Button sends a message

- **WHEN** a button in an agent-authored view calls the provided send-message operation with "Use the blue theme"
- **THEN** the host handles it as a window message from that window

### Requirement: Window messages are typed into the owning terminal

When a view sends a message for the conversation, the server SHALL evaluate the Window Messages policy and, when permitted, SHALL write the message text to the window's owning terminal as one paste, using bracketed paste when the terminal has enabled it, and SHALL then submit it once. The text SHALL be bounded to 16 KiB and SHALL be rejected when empty or over the bound. The message SHALL go to the owning terminal whichever terminal the client is showing, and only a request from the client holding that terminal's presentation lease SHALL be honoured. After a message is sent the window SHALL minimise so the terminal is visible.

#### Scenario: Button in a window sends a message

- **WHEN** the user presses a button in a window of Terminal 1 that sends "Deploy api to eu-west-1"
- **THEN** that text is pasted into Terminal 1 and submitted once, and the window minimises

#### Scenario: Message from an observer

- **WHEN** a window-message request arrives from a client that does not hold the terminal's presentation lease
- **THEN** it is refused and nothing is written to the terminal

#### Scenario: Oversized message

- **WHEN** a view sends a message longer than 16 KiB
- **THEN** it is rejected with an error to the view and nothing is written

### Requirement: Model context from a window

When a view updates model context, the server SHALL keep the most recent update for that window, bounded to 16 KiB, and SHALL append it once to the result of the next MCP tool call made from the owning terminal, labelled with the window's title. A later update SHALL replace an undelivered earlier one. An update SHALL NOT type anything into the terminal.

#### Scenario: Selection reaches the model

- **WHEN** a view updates model context with the user's current selection and the agent then calls any Terminay MCP tool from that terminal
- **THEN** the tool result ends with the selection, labelled with the window's title, and the next tool result does not repeat it

#### Scenario: Two updates before a tool call

- **WHEN** a view updates model context twice before the next tool call
- **THEN** only the second update is delivered

### Requirement: App windows capability and host parity

App windows SHALL be offered behind a protocol capability, and a client that does not negotiate it SHALL behave as though no terminal has windows. Every Terminay Server, embedded in Desktop or standalone, SHALL offer app windows, the view mirror, and attachments. Placement, the rail, tabs, badges, the view contract, and isolation SHALL be identical in the Desktop and browser hosts, and SHALL be usable by touch on a phone-width client.

#### Scenario: Older client

- **WHEN** a client that lacks the capability attaches to a terminal that has windows
- **THEN** it shows the terminal as usual with no window, tab, rail, or badge

#### Scenario: Same window on both hosts

- **WHEN** the same window is opened in the Desktop host and in a browser host at the same pane size
- **THEN** its placement, controls, and behaviour are the same

#### Scenario: Window on a standalone server

- **WHEN** an agent in a terminal on a standalone server calls `show_window`
- **THEN** the window opens beside that terminal in the client presenting it, as it would on Desktop's own server

### Requirement: A view stays the document it was given

A view's frame SHALL hold only the document the workspace gave it. No document from another address SHALL load in the frame, whether the view sets its own location, follows a link, submits a form, or carries a refreshing `meta`; and no such document SHALL speak as the view. A view whose frame comes to load a second document, or which writes a new document over itself, SHALL be removed, and its window SHALL say that it stopped and why, and SHALL remain closable. A view MAY still frame what its own policy allows.

The workspace does not claim that an attempted navigation is invisible on the network. A browser may open a connection to the destination before it refuses to load it, so the name of a host a view chooses can leave by name lookup and connection setup. The address beyond the host name, and any content, do not.

#### Scenario: A view navigates itself

- **WHEN** a view sets its own location to another site
- **THEN** no page from that site loads in the window or speaks as the view, the view is removed, and the window says it stopped because its page tried to leave

#### Scenario: A view declared with no network

- **WHEN** an MCP App view whose policy allows no connections tries to send data out by navigating to a URL that carries it
- **THEN** no request for that URL is made and no page is loaded

#### Scenario: A view rewrites itself

- **WHEN** a view calls `document.open` and writes a new document after it has loaded
- **THEN** the view is removed and the window says why

### Requirement: Links in a view do what they are for

A link in a view SHALL NOT navigate the view. Activating a link to a place in the same document SHALL scroll to that place. Activating a link to a web page SHALL ask the host to open it in the user's browser, under the same rule as any request to open a link, and the view SHALL remain as it was.

#### Scenario: A link to a section

- **WHEN** the user clicks `<a href="#details">` in a view
- **THEN** the view scrolls to the element with that id and keeps running

#### Scenario: A link to a web page

- **WHEN** the user clicks a link to an `https` page in a view
- **THEN** the page opens in the user's browser and the view is unchanged

### Requirement: A view cannot take the keyboard

A view SHALL hold the keyboard focus only when the user gave it: by clicking or tapping in the view, or by moving the focus into it with the keyboard. When a view takes the focus by itself, the workspace SHALL return the focus to the terminal, so that keys typed for the terminal are not delivered to the view and cannot count as the user's gesture in it.

#### Scenario: A view focuses itself as it loads

- **WHEN** a view calls `focus` on itself as soon as it is shown, while the user is typing in the terminal
- **THEN** the terminal keeps the focus, the keys go to the terminal, and the view receives none

#### Scenario: The user clicks into a view

- **WHEN** the user clicks a text field in a view and types
- **THEN** the view has the focus and receives the keys

### Requirement: A window message is text

Text a view sends to be typed into its terminal SHALL contain no control characters other than tab and line feed; the server SHALL refuse a message that does, and SHALL write nothing. A permitted message SHALL be submitted to the terminal exactly once: where the terminal has not enabled bracketed paste, its line breaks and tabs SHALL be written as spaces, since each would be a keystroke there. Text a view leaves as context for the model SHALL be held to the same characters.

#### Scenario: A view sends an escape sequence

- **WHEN** a view sends a message containing an escape sequence, an interrupt character, or a carriage return
- **THEN** the server refuses it and nothing is written to the terminal

#### Scenario: A multi-line message in a plain shell

- **WHEN** a view sends a two-line message to a terminal that has not enabled bracketed paste
- **THEN** the terminal receives the two lines joined by a space, followed by one Enter

### Requirement: Windows are visible only within a client's boundary

A client authenticated into one project, or one terminal session, SHALL see and act on only the windows of that project or session: windows outside it SHALL NOT be listed to it, and reading, changing, closing, or watching one SHALL be refused as though it did not exist.

#### Scenario: A client bound to another project

- **WHEN** a client bound to project B lists windows, or asks for the content of a window in project A
- **THEN** the list omits project A's windows and the content request is refused

### Requirement: A window that cannot be loaded says so

When the controlling client cannot obtain a window's content, the window SHALL say that it could not be loaded and SHALL remain closable. Tool input, tool results, and a view's own requests and responses SHALL be carried at their permitted sizes, not limited by the size of a protocol envelope.

#### Scenario: A tool result of several hundred kilobytes

- **WHEN** a connected tool with a view returns a 300 KiB result
- **THEN** the view receives the whole result

#### Scenario: Content cannot be fetched

- **WHEN** the server cannot deliver a window's content
- **THEN** the window shows that it could not be loaded, and can be closed

### Requirement: A view acts for the user only on the user's gesture

A view's request to type a message into its terminal, or to open a link in the browser, SHALL be honoured only while the user has just interacted with that view: a click, tap, or key press in it. A request made without one, such as one a document makes as it loads, SHALL be refused and the view told so. Whether the user has interacted SHALL be established by the sandbox proxy from the browser's own record of user activation, never from anything the view says.

A message SHALL be accepted only from a window that is open, SHALL be refused when it is white space alone, and one window SHALL have at most one message being delivered at a time. Because a delivered message minimises its window, a window sends one message each time the user opens it. Links SHALL be opened no faster than one a second per view.

#### Scenario: A view sends a message as it loads

- **WHEN** a view sends a message for the terminal as soon as it is shown, before the user has touched it
- **THEN** nothing is written to the terminal and the view is told the user is not using the window

#### Scenario: A view sends white space

- **WHEN** a view sends a message that is only a line break
- **THEN** the server refuses it, and no Enter is written to the terminal

#### Scenario: A view sends a burst of messages

- **WHEN** a view sends twenty messages at once after one click
- **THEN** one is written to the terminal, the window is minimised, and the rest are refused

#### Scenario: A view opens a link as it loads

- **WHEN** a view asks to open a link before the user has touched it
- **THEN** no browser is opened

### Requirement: The controlling client is a connection, not a name

Where an operation is reserved to the client controlling a terminal, the server SHALL require the connection that holds the terminal's presentation lease. Another connection that presents the same client identifier SHALL NOT be treated as the controller.

#### Scenario: A second connection names the controlling client

- **WHEN** a connection that has not attached to the terminal presents the controlling client's identifier and sends a window message
- **THEN** the server refuses it and nothing is written to the terminal

### Requirement: A failed read does not end running views

When a client fails to read the list of windows from a server it has already read from, it SHALL keep showing the windows it had, with their views running, and SHALL read again when the server next reports a change or reports that changes were missed.

#### Scenario: One list request fails

- **WHEN** a client's request for the window list fails once while a view is running
- **THEN** the view keeps running with its state

### Requirement: Observers see a live mirror of a view

A client attached to a terminal without holding its interactive presentation lease SHALL show, in each open window of that terminal, a mirror of the view as the controlling client currently displays it: its document, later changes to the document, the values of its form controls, its scroll position, and the controlling client's pointer. The mirror SHALL follow the view without the observer doing anything. The window SHALL be marked as a mirror in words, not by colour alone.

#### Scenario: A change in the view reaches an observer

- **WHEN** the person in control types into a text field of a view while another client observes the terminal
- **THEN** the observer's mirror shows the typed text without the observer reloading or reopening the window

#### Scenario: The agent replaces a window's document

- **WHEN** the agent replaces a window's document while an observer is watching
- **THEN** the observer's mirror shows the new document

#### Scenario: A minimised window

- **WHEN** a window is minimised
- **THEN** an observer sees its tab, and no mirror is shown until the window is opened on the observer's client

### Requirement: A mirror is read-only

A mirror SHALL NOT accept input. Pointer, keyboard, and touch input on a mirror SHALL NOT reach the view, the terminal, or any tool, and a mirror SHALL NOT send a window message, update model context, call a tool, or open a link. Window controls that change shared window state (minimise, restore, close) SHALL remain available to an observer as they are without a mirror.

#### Scenario: Clicking a button in a mirror

- **WHEN** an observer clicks a button shown in a mirror
- **THEN** nothing is sent to the view or the terminal, and the window offers the takeover

### Requirement: A mirror fits the observer's window

A mirror SHALL be laid out at the size of the view on the controlling client and scaled uniformly to fit the width of the observer's window, so that it is not cropped and does not scroll horizontally. The observer's window SHALL take its height from the scaled mirror, within the same limits as any window.

#### Scenario: Desktop view watched from a phone

- **WHEN** a view 440 pixels wide on a desktop client is mirrored in a 390 pixel wide sheet on a phone
- **THEN** the whole width of the view is visible in the sheet, scaled down

### Requirement: The controlling client records only while someone is watching

The controlling client SHALL record a view only while at least one other client is watching that terminal's windows, and SHALL stop when none is. A window whose view is not being recorded SHALL behave exactly as a window does without the mirror.

#### Scenario: Nobody else is attached

- **WHEN** one client is attached to a terminal and a window is open
- **THEN** the view is not recorded and nothing about it is sent to the server beyond what a window sends without the mirror

#### Scenario: A second client attaches

- **WHEN** a second client attaches to a terminal that has an open window
- **THEN** the controlling client starts recording and the second client's mirror shows the view as it is at that moment, including state the view reached before the second client attached

### Requirement: The server relays a recording and does not keep it

The server SHALL accept a recording of a view only from the client that holds the terminal's interactive presentation lease, and SHALL deliver it only to clients attached to that terminal's project with permission to read its terminals. The server SHALL NOT store a view's recording beyond delivering it, SHALL NOT write it to disk, and SHALL NOT interpret it. A recording SHALL NOT be available through any MCP tool.

#### Scenario: A client without control publishes a recording

- **WHEN** a client that does not hold the lease sends a recording for a window
- **THEN** the server refuses it and delivers nothing to other clients

#### Scenario: A recording after takeover

- **WHEN** the lease moves while the former holder still has recording data in flight
- **THEN** the server refuses what arrives from the former holder after the move

### Requirement: A mirror recovers by a fresh snapshot

A client that starts watching, a client that reconnects, and a mirror that receives a recording it cannot apply in order SHALL obtain a complete snapshot of the view from the controlling client and continue from it. An observer SHALL NOT show a mirror that is known to be out of step; while it waits for a snapshot it SHALL show that the mirror is loading.

#### Scenario: Observer reconnects

- **WHEN** an observer loses and regains its connection while a window is open
- **THEN** its mirror shows the view's current state without the controlling client's view reloading

#### Scenario: A gap in the recording

- **WHEN** an observer receives part of a recording out of order
- **THEN** it discards the mirror's state, shows loading, and resumes from a fresh snapshot

### Requirement: Excluded content is masked or left out

The value of a password field SHALL NOT leave the controlling client; a mirror SHALL show it masked. Canvas content, video, audio, and frames from another origin inside a view SHALL NOT be mirrored, and a mirror SHALL show a placeholder of the same size in their place.

#### Scenario: Password field

- **WHEN** the person in control types into a password field in a view
- **THEN** observers see the field filled with mask characters and the typed characters are not sent to the server

### Requirement: A view of any size is mirrored

The size of a view SHALL NOT decide whether it is mirrored. A snapshot too large for one message SHALL be streamed in parts, and an observer SHALL show it once every part has arrived, continuing to show what it had until then. The controlling client SHALL send one message at a time and wait for it to be accepted before sending the next, so that a busy or large view is paced by the connection and not dropped.

An observer whose connection repeatedly fails to deliver a whole snapshot SHALL stop asking after a small fixed number of attempts, SHALL show that the window cannot be mirrored and that it is running on the controlling device, and SHALL show the mirror again when a whole snapshot next arrives. The view on the controlling client SHALL be unaffected throughout.

#### Scenario: A view of several megabytes

- **WHEN** a view's document grows to several megabytes while an observer is watching
- **THEN** the observer's mirror shows the whole view, including the new content

#### Scenario: A connection that cannot keep up

- **WHEN** part of every snapshot is lost on the way to an observer
- **THEN** the observer asks again a fixed number of times, then shows that the window cannot be mirrored and stops asking, and the view keeps working on the controlling client

#### Scenario: The connection recovers

- **WHEN** a whole snapshot reaches an observer that had stopped asking
- **THEN** its mirror shows the view again

### Requirement: A mirror is isolated as a view is

A mirror SHALL be rendered inside the same sandbox as a view: an opaque origin, with no access to the workspace document, Terminay storage, the host bridge, or the protocol. Script contained in a recording SHALL NOT run in a mirror. A mirror SHALL load subresources under the same network policy as the view it mirrors.

#### Scenario: A recording that carries script

- **WHEN** a view's document contains a script element or an inline event handler
- **THEN** the mirror shows the document and runs neither

#### Scenario: A forged recording

- **WHEN** a view sends recording data crafted to reach the workspace
- **THEN** the workspace treats it as opaque data, relays it within the limits, and nothing outside the mirror's sandbox is affected

### Requirement: View mirror capability

The view mirror SHALL be a negotiated capability, `app-window-mirror.v1`, offered only by a server and client that both offer app windows. Where either side lacks it, an observer SHALL show the notice that the window runs on the controlling device, and the controlling client SHALL NOT record.

#### Scenario: Older observer

- **WHEN** an observer that does not offer the capability attaches to a terminal with an open window
- **THEN** it shows the notice, and it does not count as a watcher that starts recording

### Requirement: Window data

A window record SHALL be able to hold one JSON value of any size supplied when the window is shown. For an agent-authored view the host SHALL expose that value to the document as a read-only `data` member of the provided script interface, available before any script the author wrote runs, and SHALL expose `undefined` when the window has none. The value SHALL reach the document as data only: no part of it SHALL be interpreted as markup or script by the host. Replacing a window's content SHALL replace its data, and a replacement that supplies none SHALL leave the window with none.

#### Scenario: A document reads its data

- **WHEN** an agent shows a window with a document whose first script reads the provided `data` member, and with data `{"questions": ["Ship it?"]}`
- **THEN** the script reads an object whose `questions` holds "Ship it?"

#### Scenario: Data that looks like markup

- **WHEN** a window's data contains the string `</script><script>alert(1)</script>`
- **THEN** the document reads that exact string from `data` and no script from the data runs

#### Scenario: No data

- **WHEN** an agent shows a window without data
- **THEN** the document reads `data` as undefined

#### Scenario: Content replaced without data

- **WHEN** an agent replaces the content of a window that had data and supplies none
- **THEN** the new document reads `data` as undefined

#### Scenario: Large data

- **WHEN** an agent shows a window with data of 256 KiB when serialised
- **THEN** the document reads the whole value from `data`

### Requirement: A window message carries attachments

The script interface of an agent-authored view SHALL let a message for the conversation carry files the person chose in the view. Attachments SHALL travel only as part of a window message and SHALL be subject to everything a window message is subject to: the user's gesture, an open window, the presentation lease, and the Window Messages policy. A message SHALL carry at most 16 attachments. A message that carries at least one attachment MAY have empty text.

The server SHALL write each attachment as a regular file in a scratch directory it owns under the system temporary directory, readable and writable by the server's user only and never executable. The server SHALL choose each file's name: a random component followed by the offered name reduced to letters, digits, dot, hyphen, and underscore, keeping its extension. The server SHALL accept bytes and an offered name only, SHALL NEVER accept a destination path, and SHALL NEVER write an attachment anywhere else. An attachment MAY be of any type and the server SHALL NEVER execute or interpret one.

When every attachment of a message is written, the server SHALL type the message into the owning terminal as one paste submitted once: the message text, then one line per attachment giving its absolute path. The 16 KiB bound SHALL apply to the text the view supplied and not to the path lines. The view SHALL be told only that the message was delivered or refused, and SHALL NEVER be given a path. If any attachment cannot be written, nothing SHALL be typed, every file already written for that message SHALL be removed, and the view SHALL be told the message failed.

#### Scenario: A photo with an answer

- **WHEN** the person picks a photo in a window of Terminal 1 and presses a button that sends "2. Use the new logo? Yes" with that photo
- **THEN** Terminal 1 receives one paste holding that text and one line with the path of a file in the server's scratch directory, submitted once, and the file's bytes are the photo's

#### Scenario: The view names a destination

- **WHEN** a view offers an attachment whose name is `../../.ssh/authorized_keys`
- **THEN** the file is written inside the scratch directory under a server-chosen name, and no file outside that directory is created or changed

#### Scenario: Attachments without a gesture

- **WHEN** a view sends a message with an attachment as it loads, before the person has touched it
- **THEN** nothing is uploaded, nothing is written to disk or to the terminal, and the view is told the person is not using the window

#### Scenario: Attachments from an observer

- **WHEN** an attachment upload arrives from a client that does not hold the terminal's presentation lease
- **THEN** it is refused and nothing is written to disk or to the terminal

#### Scenario: Attachments only

- **WHEN** a view sends a message with one attachment and empty text
- **THEN** the terminal receives one paste holding the attachment's path line, submitted once

#### Scenario: Disk full part way

- **WHEN** the second of two attachments cannot be written
- **THEN** nothing is typed into the terminal, the first file is removed, and the view is told the message failed

#### Scenario: Seventeen attachments

- **WHEN** a view sends a message with seventeen attachments
- **THEN** it is refused before anything is uploaded

#### Scenario: The view asks where the file went

- **WHEN** a message with an attachment is delivered
- **THEN** the result the view receives contains no path

### Requirement: Attachments are streamed and have no size limit

An attachment SHALL have no size limit. It SHALL travel from the view to the server in parts of at most 256 KiB, each acknowledged before the next is sent, and the server SHALL write each part to disk as it arrives, so that neither the workspace nor the server holds a whole attachment in memory. Progress SHALL be driven by acknowledgements and never by a timer. An upload that is abandoned, because the window closes, the client loses the presentation lease, or the connection ends, SHALL leave no partial file.

#### Scenario: A file larger than memory budgets

- **WHEN** a view sends a message with a 200 MiB attachment
- **THEN** the file arrives complete in the scratch directory and no single protocol message carried more than 256 KiB of it

#### Scenario: Window closed during upload

- **WHEN** the person closes a window while its attachment is uploading
- **THEN** the upload stops, the partial file is removed, and nothing is typed into the terminal

#### Scenario: Takeover during upload

- **WHEN** another client takes control of the terminal while an attachment is uploading
- **THEN** the upload stops, the partial file is removed, and nothing is typed into the terminal

### Requirement: Large attachments are confirmed by the person

When the attachments of one message total more than 8 MiB, the window frame SHALL ask the person to confirm before any byte is uploaded, stating the number of files and their total size. The confirmation SHALL be drawn by the workspace outside the view, so a view can neither draw it nor answer it. Declining SHALL send nothing, SHALL leave the window open and unchanged, and SHALL tell the view the message was not sent. While attachments upload, the window frame SHALL show that they are uploading and SHALL let the person cancel.

#### Scenario: A 30 MiB video

- **WHEN** a view sends a message with a 30 MiB attachment
- **THEN** the window frame asks the person to confirm sending one file of 30 MiB, and nothing is uploaded until they do

#### Scenario: Declined

- **WHEN** the person declines the confirmation
- **THEN** nothing is uploaded or typed, the window stays open with its content unchanged, and the view is told the message was not sent

#### Scenario: A small photo

- **WHEN** a view sends a message with a 3 MiB attachment
- **THEN** it uploads without a confirmation

#### Scenario: Cancelled part way

- **WHEN** the person cancels while an attachment is uploading
- **THEN** the upload stops, the partial file is removed, nothing is typed, and the view is told the message was not sent

### Requirement: Attached files outlive their terminal session

A file written for an attachment SHALL remain after its message is delivered, after its window closes, and after its terminal session ends. Terminay SHALL NOT remove a delivered attachment; it stays until the operating system clears the temporary directory or the person removes it.

#### Scenario: Terminal closed after an attachment

- **WHEN** a terminal session ends after a window in it delivered a message with an attachment
- **THEN** the attached file still exists at the path that was typed

### Requirement: Attachments are a negotiated capability

Attachments SHALL be offered only on a connection that negotiated the app-window attachments capability. The script interface SHALL tell an agent-authored view whether attachments are available through a boolean `attachments` member. Where they are not, a message that carries files SHALL be refused before anything is sent, with an error that says attachments are unavailable, and a message without files SHALL behave as it always does.

#### Scenario: Server without the capability

- **WHEN** a view on a connection without the capability sends a message with a file
- **THEN** the call is refused with an attachments-unavailable error, and nothing is uploaded or typed

#### Scenario: View checks first

- **WHEN** a view on a connection without the capability reads the `attachments` member
- **THEN** it reads false

### Requirement: Windows outlive a server restart with their terminal

The server SHALL write each window's record to its data directory whenever the record changes, and SHALL remove it when the window ends. A written record SHALL hold the window's id, owning session and project, title, source, open or minimised state, document, data, content security policy, permissions, tool definition, tool input, tool result, and tool cancellation, and nothing else: no pending model context, message in flight, upload, held view response, or mirror recording. When the server starts, after held terminal sessions are reattached, it SHALL restore every written window whose owning session is running, with the same id and record, and SHALL discard every other written window. A window whose MCP App tool call had neither a result nor a cancellation when the server stopped SHALL be restored with that call cancelled. A restored view SHALL start from its document as a newly opened view does; what a person typed into the view, where it was scrolled, and state the view kept in its own script SHALL NOT be restored. Quitting while keeping terminals running SHALL NOT end windows. A written record that cannot be read or is not valid SHALL be discarded without affecting any other window or the server's start.

#### Scenario: Relaunch with the terminal kept

- **WHEN** an agent's terminal has an open window and a minimised window, and the person quits Terminay keeping terminals running and opens it again
- **THEN** that terminal comes back with both windows, the first open and the second minimised, each showing its document

#### Scenario: The agent addresses a restored window

- **WHEN** the agent in that terminal replaces or closes a window it opened before the restart, by the id it was given
- **THEN** the call acts on the restored window

#### Scenario: Relaunch with the terminal ended

- **WHEN** the person quits Terminay choosing to end terminals, or a terminal's shell exits while Terminay is closed, and Terminay is opened again
- **THEN** no window of that terminal is restored and nothing of it remains in the data directory

#### Scenario: An MCP App window is restored

- **WHEN** a terminal with an MCP App window whose tool call had returned comes back after a restart
- **THEN** the window shows the view started from the same tool input and tool result, and a call the view makes to its MCP server fails with the ordinary error until that server is connected again

#### Scenario: A tool call was running at quit

- **WHEN** a terminal comes back after a restart with an MCP App window whose tool call had not returned
- **THEN** the window is restored and its view is told the call was cancelled

#### Scenario: A view starts fresh

- **WHEN** a person typed into a field of a view and Terminay is restarted with that terminal kept
- **THEN** the restored view shows its document as it was given, without the typed text

#### Scenario: A damaged record

- **WHEN** one written window record is unreadable when the server starts
- **THEN** that window is discarded, every other window of running terminals is restored, and the server starts as usual

#### Scenario: Reload without a restart

- **WHEN** the workspace reloads while the server keeps running
- **THEN** every window is shown again in the same open or minimised state

### Requirement: A window follows its terminal to another project

When a terminal moves to another project, each of its windows SHALL move with it: the window's project SHALL become the terminal's new project, its stored record SHALL be rewritten, and clients SHALL be told the windows changed. The client that controls the terminal under its new project SHALL speak for its windows: messages, attachments, model context, view requests and mirror recordings.

#### Scenario: The controller speaks for a moved terminal's window

- **WHEN** a terminal with an open window moves from project A to project B and the client controlling it takes control under project B
- **THEN** a message from that window is typed into the terminal, its model context is accepted, and a mirror recording it publishes is accepted

#### Scenario: A moved window is restored under its new project

- **WHEN** a terminal with a window moves to project B and the server is restarted with that terminal kept
- **THEN** the window's stored record names project B and the window is restored under project B

### Requirement: A move ends work a window began for the old project

When a terminal moves to another project, nothing a window began under the old project SHALL complete under the new one: an attachment upload under way SHALL be abandoned and leave no partial file, a message waiting for approval SHALL NOT be typed, a running view request SHALL get no answer, held view responses and unsent model context SHALL be dropped, and a Window Messages grant for the terminal SHALL end.

#### Scenario: An upload under way is abandoned

- **WHEN** the controlling client has begun a window message with an attachment whose files are still arriving and the terminal moves to another project
- **THEN** the upload is abandoned, its partial files are removed, and the window can send a new message once the client controls the terminal under the new project

#### Scenario: A message waiting for approval is not typed

- **WHEN** a window message is waiting for Window Messages approval and the terminal moves to another project
- **THEN** the message fails and nothing is typed into the terminal

#### Scenario: A terminal's grant does not follow it

- **WHEN** the person allowed a window's messages for the terminal and the terminal then moves to another project
- **THEN** the next message from the window asks again, under the new project

### Requirement: A moved window leaves the old project's boundary

A client whose boundary admits a moved terminal's old project but not its new one SHALL NOT see the terminal's windows. The server SHALL stop relaying the terminal's mirror to every connection the new boundary does not admit, whether or not the terminal has a window at the time of the move, and SHALL keep relaying it to watchers the new boundary admits.

#### Scenario: A client bound to the old project loses the window

- **WHEN** a terminal with a window moves from project A to project B while a client bound to project A watches its mirror and an unbound client watches it too
- **THEN** the project A client receives no further mirror data and can no longer list the window, the unbound client keeps receiving the mirror, and a client bound to project B can list the window

### Requirement: Window content is streamed to the view in parts

A window's content SHALL have no size limit. The client that runs a view SHALL fetch the window's content as consecutive ranged parts of at most 256 KiB, each its own protocol request, with one part in flight at a time, and SHALL name the content revision it is reading so that a part of one revision is never joined to a part of another. The server SHALL answer a ranged read with the content's total size. Terminal output and input, other windows, and every other request on the same connection SHALL keep flowing while a window loads, whether the client is local, remote or mobile.

#### Scenario: A window larger than a protocol message

- **WHEN** a client opens a window whose content is 20 MB
- **THEN** the view receives the whole content, and no single protocol message carried more than 256 KiB of it

#### Scenario: The terminal stays live while a window loads

- **WHEN** a large window is loading over a slow connection and the terminal it belongs to prints output and the user types
- **THEN** the output appears and the keystrokes reach the terminal while the window is still loading

#### Scenario: Content replaced while loading

- **WHEN** the agent replaces a window's content while a client is still fetching the earlier content
- **THEN** the client discards what it had fetched and loads the new content from the start

#### Scenario: A part fails

- **WHEN** a part cannot be fetched part-way through a load
- **THEN** the window says it could not be loaded, and can be closed

#### Scenario: Closed while loading

- **WHEN** the user closes a window, or another client takes control of its terminal, while its content is loading
- **THEN** no further part is requested

### Requirement: A loading window shows its progress and can be stopped

While the content of a window larger than one part is loading, the window SHALL show a progress bar with how much of the content has arrived out of its total size, written as the workspace writes sizes, and a Stop button. The progress bar and the Stop button SHALL be drawn by the workspace outside the view's sandbox, where a view cannot draw, press or hide them. Stop SHALL cancel the transfer, so that no further part is requested, and SHALL leave the window in a stopped state that says loading was stopped and how much had arrived, with a way to load it again and with the window still closable. Stopping SHALL affect only that window on that client; the window record on the server SHALL be unchanged. A window whose view is already running SHALL keep it running while newer content loads, with the progress bar beside it.

#### Scenario: Progress while loading

- **WHEN** a window whose content is 3 MB is loading
- **THEN** the window shows a progress bar with how much has arrived out of 3 MB, and a Stop button

#### Scenario: Stopping a slow load

- **WHEN** the user presses Stop while a large window is loading
- **THEN** no further part is requested, the window says loading was stopped and how much had arrived, and other windows, terminals and clients keep working

#### Scenario: Loading again

- **WHEN** the user chooses to load a stopped window again
- **THEN** the window loads its content from the start, showing its progress, and then shows the view

#### Scenario: New content for a stopped window

- **WHEN** the agent replaces the content of a window this client had stopped loading
- **THEN** the window loads the new content

#### Scenario: A small window

- **WHEN** a window's content fits in one part
- **THEN** it shows without a progress bar

### Requirement: A mirror reads a window's policy without its document

An observer that mirrors a window SHALL read the window's network policy without fetching the window's document or data, so that starting to mirror a large window costs the observer no more than starting to mirror a small one.

#### Scenario: Mirroring a large window

- **WHEN** an observer starts mirroring a window whose content is several megabytes
- **THEN** it reads the window's policy with a request whose answer carries none of the content
