# mcp-workspace-view Specification

## Purpose

Define scoped MCP operations on the calling agent’s client, including layout, tab, folder and file-viewer actions.

## Requirements

### Requirement: The agent's client

A view operation from an MCP caller SHALL be applied by exactly one client, the
**agent's client**. For a terminal caller, that SHALL be the client holding the
calling terminal's presentation lease, on the connection that holds it. For a
chat caller, it SHALL be the client connection that sent the chat's most recent
message, which the server SHALL hold in memory only and SHALL forget when that
connection closes. For a bot
execution caller, it SHALL be the client connection that sent the bot its most
recent message, while that connection stays open, which the server SHALL hold
in memory only. Otherwise it SHALL be the most recently attached client
connection that is not bound to one project, so a bot run by a trigger acts on
the window the user most recently opened.
When no agent's client exists, or it has not attached as
able to apply view operations, a view operation SHALL fail with
`renderer_unavailable` and SHALL change nothing. No other client's view SHALL
change because of an agent's view operation.

#### Scenario: Terminal caller on one of two devices

- **WHEN** an agent in a terminal that device A presents calls `focus_tab`,
  while device B shows the same project
- **THEN** device A shows that tab in front and device B's view is unchanged

#### Scenario: Chat caller

- **WHEN** a user sends Pixel a message from one window and Pixel then calls
  `arrange_tabs`
- **THEN** that window's tabs are arranged and no other window's are

#### Scenario: No client is presenting the caller

- **WHEN** an automation terminal no client presents calls `move_tab`
- **THEN** the call fails with `renderer_unavailable` and nothing moves

#### Scenario: Bot calls a view operation

- **WHEN** a user messages a bot that has Terminay MCP access from one window, and its execution calls `arrange_tabs` for a 2x2 grid
- **THEN** that window's tabs are arranged in the grid and no other window's are

#### Scenario: Trigger run with nobody talking to the bot

- **WHEN** a trigger starts an execution of a bot with Terminay MCP access, and it calls `get_layout` while two windows are open
- **THEN** it receives the layout of the window that attached most recently

#### Scenario: Bot with no window open

- **WHEN** no window is attached and a bot execution calls `focus_tab`
- **THEN** the call fails with `renderer_unavailable` and nothing changes, and `open_terminal` from the same execution still creates its terminal

### Requirement: View request relay

The server SHALL deliver a view operation as a transient
`workspace-view.request` event addressed to the agent's client and connection.
It SHALL accept the result only through a `workspace-view.respond` command from
that same connection. A client SHALL attach once per connection with
`workspace-view.attach` before it receives view requests. A reply SHALL be at
most 256 KiB. A request SHALL fail with `renderer_unavailable` when its
connection closes or no reply arrives within 10 seconds, and SHALL fail with
`cancelled` when the MCP request is cancelled. The relay SHALL retain nothing
except its pending requests and its table of attached connections.

#### Scenario: Reply from another connection

- **WHEN** a connection other than the addressed one sends
  `workspace-view.respond` for a pending request
- **THEN** it is refused and the pending request is unaffected

#### Scenario: Client closes mid-request

- **WHEN** the agent's client disconnects while a view request is pending
- **THEN** the request fails with `renderer_unavailable`

### Requirement: Scope is checked on the server, before and after

Every project, folder, tab, and terminal a view operation names SHALL be
resolved against the caller's capability scope on the server before the request
is sent. A reference outside scope SHALL fail as not found. A client's reply
SHALL be treated as untrusted data. The server SHALL validate its shape, SHALL
drop any project, folder, tab, or terminal outside the caller's scope, and SHALL
report projects only by the opaque handles `list_terminals` uses. A reply SHALL
NEVER grant or widen authority.

#### Scenario: Project-scope agent names another project's tab

- **WHEN** a project-scope agent passes `focus_tab` a tab id from another
  project
- **THEN** the call fails as not found and no request reaches any client

#### Scenario: Reply names an out-of-scope terminal

- **WHEN** a client's layout reply includes a terminal outside the caller's
  project
- **THEN** that terminal is omitted from the result the agent receives

### Requirement: Layout description

`get_layout` SHALL return the agent's client's view of one project in scope: by
default the project that client shows, else the project the caller names. A
project-scope caller SHALL only ever see its own project. The result SHALL
include:

- what the client shows: its project and folder;
- the project's folders, each with its id, name, kind, and whether it is the
  selected one;
- the shown folder's pane tree, where a split node gives its `row` or `column`
  direction and each child's `size` as a fraction of the split, and a pane
  gives its tabs in order (each with its tab id, terminal handle for a
  terminal, kind, title, and whether it is the pane's active tab);
- the focused tab.

Every view-changing tool SHALL return this description, after the change, as
`layout`.

#### Scenario: Two side-by-side terminals

- **WHEN** a folder shows two terminals side by side and an agent calls
  `get_layout`
- **THEN** the root is a `row` split of two panes, each pane has one terminal
  tab carrying its terminal handle, and both sizes sum to 1

#### Scenario: Result after a change

- **WHEN** `move_tab` succeeds
- **THEN** its result's `layout` shows the tab in its new pane

### Requirement: View tools

Terminay SHALL expose these view tools, each acting on the agent's client:

- `focus_tab` shows a tab's project and folder and brings the tab to the front.
- `move_tab` places a tab `right`, `left`, `above`, or `below` another tab's
  pane, or into that pane (`center`).
- `resize_pane` sets the width and/or height of a tab's pane as a fraction
  between 0.05 and 0.95 of the workspace.
- `arrange_tabs` arranges the shown folder's tabs, or a listed subset, as a
  `grid`, `columns`, `rows`, or a single `tabs` stack, with equal sizes.
- `focus_project` shows a project in scope.
- `select_folder` shows a folder of a project in scope.
- `open_file` opens a file viewer tab for a file the agent names, as Opening a
  file describes.
- `close_tab` closes a tab as closing it by hand does, including that client's
  close protection.

A tab parameter SHALL accept a tab id from a layout or a terminal handle.
Moving, resizing, and arranging SHALL keep each terminal's mounted emulator and
attachment. `open_file` SHALL NEVER return file content. Its failure SHALL NOT
distinguish a missing file from an unreadable one.

#### Scenario: Building a 2x2 grid

- **WHEN** a folder shows four terminals as tabs of one pane and an agent calls
  `arrange_tabs` with `grid`
- **THEN** the client shows two columns of two panes, each with one of the four
  terminals, and the returned layout says so

#### Scenario: Moving a tab beside another

- **WHEN** an agent calls `move_tab` with `position: "below"`
- **THEN** the tab is in a new pane below the target's pane, and its terminal
  keeps its output and position

#### Scenario: Opening a file

- **WHEN** an agent calls `open_file` with a path inside the project root
- **THEN** a file viewer tab for it opens on the agent's client and the result
  carries the tab id and layout, not the file's content

#### Scenario: Path outside the root

- **WHEN** an agent calls `open_file` with the path of a readable file outside
  the project root
- **THEN** a read-only file viewer tab for it opens on the agent's client

### Requirement: Opening a file

`open_file` SHALL open a file viewer tab on the agent's client for any readable
regular file the agent names, wherever it is on the server: inside the
project's root, outside it, or in a project that has no root. A path SHALL be
absolute, begin with `~` for the server account's home, or be relative to the
project's root. The server SHALL find the agent's window and the project the
tab opens in before it examines the path, and SHALL decide what the path names;
the client SHALL NOT. A file whose canonical path is inside the project's root
SHALL open as any file of the project opens.

#### Scenario: Image outside the root of a project with no root

- **WHEN** an agent in a project that has no root folder calls `open_file` with
  the absolute path of a PNG image elsewhere on the server
- **THEN** a file viewer tab shows the image on the agent's client, and the
  result carries the tab id and layout, not the file's content

#### Scenario: File inside the root

- **WHEN** an agent calls `open_file` with the path of a file inside its
  project's root
- **THEN** the file opens as the project's own tab, editable, with no grant

#### Scenario: Workspace-reach caller names no project

- **WHEN** a chat calls `open_file` without `project` while its window shows a
  project
- **THEN** the file opens in that project

#### Scenario: No window

- **WHEN** an agent calls `open_file` and no Terminay window shows its terminal
- **THEN** the call fails with `renderer_unavailable` before the path is examined

### Requirement: A file outside the root opens through a read-only grant

A file whose canonical path is outside the project's root, or any file in a
project with no root, SHALL open read-only through a single-file read grant the
server issues to the agent's window connection, as a file selected in a
terminal does. The server SHALL issue it only to a connection holding `write`
scope, and SHALL otherwise fail with `out_of_scope`. The grant SHALL go to the
same window the tab opens on, SHALL NEVER reach the agent, and SHALL NOT be
issued to a window whose connection is bound to another project.

#### Scenario: File outside a rooted project

- **WHEN** an agent calls `open_file` with the absolute path of a file outside
  its project's root
- **THEN** a read-only file viewer tab shows the file, and the result carries
  neither content nor a grant id

#### Scenario: Symlink inside the root pointing outside

- **WHEN** an agent calls `open_file` with a path inside the root that is a
  symlink to a file outside it
- **THEN** the file opens read-only through a grant, not as a project file

#### Scenario: Read-only window

- **WHEN** the agent's window connection holds only `read` scope and the file is
  outside the project's root
- **THEN** the call fails with `out_of_scope` and no grant is issued

### Requirement: A file that cannot load is not opened

When the path names no readable regular file, because it is missing,
unreadable, a folder or another non-regular file, or is relative in a project
that has no root, `open_file` SHALL fail with `not_found`, SHALL open no tab,
and SHALL NOT report success. The failure SHALL be the same whichever of those
it was.

#### Scenario: Missing or unreadable file

- **WHEN** an agent calls `open_file` with a path that names no file, or a file
  the server cannot read, inside the project's root or outside it
- **THEN** the call fails with `not_found` with the same message, and no tab
  opens

#### Scenario: Folder

- **WHEN** an agent calls `open_file` with the path of a folder
- **THEN** the call fails with `not_found` and no tab opens

#### Scenario: Relative path with no root

- **WHEN** an agent in a project that has no root folder calls `open_file` with
  a relative path
- **THEN** the call fails with `not_found` and no tab opens

### Requirement: Folder tools

`create_folder` and `rename_folder` SHALL create and rename a plain folder in a
project in scope. `move_tab_to_folder` SHALL move a terminal tab to another
folder of its own project. These SHALL be workspace commands that every device
observes. A folder SHALL be accepted as a target only inside a project the
caller already reaches, and SHALL NEVER widen or narrow the caller's scope.

#### Scenario: Agent groups terminals into a folder

- **WHEN** an agent creates a folder and moves two terminals into it
- **THEN** every device shows the folder holding those two terminals

#### Scenario: Folder in an unreachable project

- **WHEN** a project-scope agent names a folder of another project
- **THEN** the call fails as not found

### Requirement: Folder housekeeping tools

`delete_folder` SHALL delete one empty plain folder of a project in scope. It SHALL fail for the General folder, and for a folder linked to a worktree, because removing a worktree is a Git action outside the MCP surface. It SHALL fail with `conflict` for a folder that still holds a tab. `reorder_folders` SHALL set the order of all of one project's folders and SHALL fail when the list it is given is not exactly that project's folders. Both SHALL be workspace commands that every device observes, and neither SHALL widen or narrow the caller's scope.

#### Scenario: Removing an emptied folder

- **WHEN** an agent moves the last tab out of a plain folder and calls `delete_folder` for it
- **THEN** the folder is removed on every device

#### Scenario: Folder that still holds a tab

- **WHEN** an agent calls `delete_folder` for a plain folder that still holds a tab
- **THEN** the call fails with `conflict`, and the folder and its tab are unchanged

#### Scenario: Worktree folder

- **WHEN** an agent calls `delete_folder` for an empty folder linked to a worktree
- **THEN** the call fails, and the folder and its worktree are unchanged

#### Scenario: Reordering with a folder from another project

- **WHEN** an agent calls `reorder_folders` with a list that includes a folder of another project
- **THEN** the call fails as not found and no order changes

### Requirement: Home tools

`focus_home` SHALL show Home on the agent's client, and SHALL bring one Home section, **Home**, **Tabs** or **Automations**, to the front when the caller names it. It SHALL require workspace reach and SHALL fail with `out_of_scope` for project reach. `focus_project` given the automation terminal space's handle SHALL show Home with the Automations section in front on the agent's client, because Home is where that space is shown. A project-reach caller can never name that handle. Home's state SHALL stay device-local presentation, and no other client's Home SHALL change.

#### Scenario: Pixel shows the dashboard

- **WHEN** a user asks Pixel from Desktop to show every tab and Pixel calls `focus_home` with section Tabs
- **THEN** that Desktop window shows Home with the Tabs section in front, and no other client changes

#### Scenario: Showing the automation space

- **WHEN** a workspace-reach caller calls `focus_project` with the automation space's handle
- **THEN** the agent's client shows Home with Automations in front

#### Scenario: Project terminal asks for Home

- **WHEN** an agent in a project terminal calls `focus_home`
- **THEN** the call fails with `out_of_scope` and no view changes

### Requirement: Every server offers workspace view

Every Terminay Server that serves the MCP control endpoint, embedded in Desktop or standalone, SHALL offer the workspace view operations and SHALL advertise `workspace-view.v1` to every client that attaches.

#### Scenario: Arranging tabs on a standalone server

- **WHEN** an agent in a terminal on a standalone server calls `arrange_tabs`
- **THEN** the client presenting that terminal arranges its tabs, as it would on Desktop's own server

#### Scenario: No client attached to a standalone server

- **WHEN** no client is attached to a standalone server and an agent in one of its terminals calls `focus_tab`
- **THEN** the call fails with `renderer_unavailable`, nothing changes, and terminal tools such as `list_terminals` still work

### Requirement: A view request waits for a project on its way to the window

A client applying a view operation that locates a tab in a named project SHALL wait up to 5 seconds for that project to reach its window. All waits of one operation SHALL share a 9-second deadline, inside the relay's 10-second limit. A project that does not arrive SHALL be refused as `unavailable`. Waiting SHALL NOT widen the projects an operation can reach, and the server's scope checks still apply.

#### Scenario: A focus request overtakes its new project

- **WHEN** the server creates a project and terminal and asks a window to focus that terminal before the window has received the project
- **THEN** the window waits, shows the project when it arrives, and brings the terminal to the front

#### Scenario: A project that never arrives

- **WHEN** a view request names a project that does not reach the window within the render wait
- **THEN** the request is refused as `unavailable` and the window's shown project does not change

#### Scenario: Lookup uses most of the deadline

- **WHEN** a project arrives late in the wait and presenting its tab then does not complete
- **THEN** the client refuses the operation by the 9-second deadline rather than leaving the relay to time out

### Requirement: A window applies view requests only from the server it shows

A client window SHALL apply a view request only while it shows the server whose connection sent it. It SHALL refuse any other request as `unavailable` before reading, waiting for or changing anything, and SHALL refuse a waiting request once the window stops showing that server; the agent's tool then fails with `renderer_unavailable`. Showing Home SHALL be served on any connection.

#### Scenario: Another server asks for the layout

- **WHEN** a window shows server A's project and an agent on attached server B calls `get_layout` through that window
- **THEN** the call fails with `renderer_unavailable` and no pane tree of server A's project is returned

#### Scenario: Another server closes or arranges a tab

- **WHEN** a window shows server A's project and an agent on attached server B calls `close_tab` or `arrange_tabs` through that window
- **THEN** the call fails with `renderer_unavailable` and no tab of server A's project is closed or moved

#### Scenario: Another server names a project still on its way

- **WHEN** an agent on attached server B calls `focus_tab` naming a project through a window showing server A
- **THEN** the window refuses at once, without waiting for the project to arrive

#### Scenario: The window switches server while a request waits

- **WHEN** an agent on server A calls `focus_tab` naming a project still on its way, and the user switches the window to server B before it arrives
- **THEN** the request is refused and nothing in server B's workspace is focused or described

#### Scenario: Another server opens a workspace window

- **WHEN** an agent on attached server B calls `open_workspace_window` through a window showing server A
- **THEN** server B creates the window and reports `presented: false` with the reason, and no window is presented for server A

#### Scenario: Another server shows Home

- **WHEN** an agent on attached server B calls `focus_home` through a window showing server A
- **THEN** the window shows Home, as it does for server A

#### Scenario: Window showing no server

- **WHEN** a window whose own server is not connected receives any view request but showing Home
- **THEN** it refuses the request and changes nothing

#### Scenario: The shown server's own request

- **WHEN** an agent on the server a window shows calls `get_layout` or `arrange_tabs`, including while that window shows Home
- **THEN** the window serves it
