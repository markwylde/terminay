## ADDED Requirements

### Requirement: Opening the server desktop

`open_desktop` SHALL open a server desktop tab on the agent's client, in the project the caller names or, by default, the project that client's commands act on. A project-reach caller SHALL only open it in its own project. The tab SHALL be the device-local desktop tab the user opens by hand, kept by that client as its own tabs are, and the server SHALL hold no record of it. The result SHALL carry the new tab's id, which every view tool accepts as a tab, and the layout after the change.

#### Scenario: Desktop in the bottom-right pane of a grid

- **WHEN** an agent calls `arrange_tabs` with `grid` for a folder with five terminals, then `open_desktop` with `beside` the bottom-right terminal and `position: "center"`
- **THEN** the agent's client shows a desktop tab in that pane, and the result carries its tab id and a layout listing it with kind `desktop`

#### Scenario: Arranging the opened tab

- **WHEN** an agent calls `move_tab` with the tab id `open_desktop` returned
- **THEN** the desktop tab moves as any other tab does

#### Scenario: Project-scope agent names another project

- **WHEN** a project-scope agent calls `open_desktop` naming another project
- **THEN** the call fails as a bad request and no request reaches any client

#### Scenario: Other windows are unchanged

- **WHEN** an agent on device A calls `open_desktop` while device B shows the same project
- **THEN** only device A gains a desktop tab

#### Scenario: The tab outlives a reload

- **WHEN** the agent's client reloads after `open_desktop` succeeded
- **THEN** the desktop tab is back in the same folder, as a tab the user opened is

#### Scenario: Trigger run with nobody talking to the bot

- **WHEN** a trigger-run bot execution calls `open_desktop` while two windows are open
- **THEN** the desktop tab opens in the window that attached most recently

### Requirement: Where an opened desktop tab goes

With `beside`, a tab of the project, the desktop tab SHALL open in that tab's folder and be placed `right`, `left`, `above` or `below` that tab's pane, or into it (`center`); `position` SHALL default to `right`. A `beside` tab in another project SHALL be refused as a bad request. A `beside` tab in a folder this window has not opened SHALL be refused as not found. Without `beside`, the desktop tab SHALL open in the project's shown folder, among the tabs of the pane in front.

#### Scenario: Beside a tab in a folder that is not shown

- **WHEN** an agent calls `open_desktop` with `beside` a terminal in a folder the window has open but is not showing
- **THEN** the desktop tab opens in that terminal's folder, placed beside it

### Requirement: An opened desktop tab comes to the front unless asked not to

Opening a desktop is the tool's purpose, so the tab SHALL come to the front, showing its project and folder, unless the caller passes `focus: false`. With `focus: false`, the tab in front of every pane, and the project and folder the client shows, SHALL stay as they were.

#### Scenario: Opening in the background

- **WHEN** an agent calls `open_desktop` with `focus: false` while the user is looking at a terminal in the same folder
- **THEN** the desktop tab is added and that terminal stays in front

#### Scenario: Home is in front

- **WHEN** the agent's client shows Home and an agent calls `open_desktop` for a project
- **THEN** the desktop tab opens in that project's shown folder, and the client shows that project with the tab in front

### Requirement: An agent learns the desktop's state

The result of `open_desktop` SHALL carry the server desktop's state as the server knows it: `ready`, `off`, `needs-setup`, `setting-up`, `failed`, `unsupported` (the host cannot run a desktop), or `unknown` when the server has not yet examined it. For every state other than `ready`, the result SHALL carry a sentence written by the server telling the agent what the user must do in the tab. The tab SHALL open in every state and SHALL show the user that state and its actions.

#### Scenario: Desktop is off

- **WHEN** an agent calls `open_desktop` while the server desktop is turned off
- **THEN** a desktop tab opens showing Turn on, the desktop stays off, and the result carries state `off` and a sentence telling the user to turn it on from the tab

#### Scenario: Desktop is running

- **WHEN** an agent calls `open_desktop` while the server desktop is ready
- **THEN** the result carries state `ready` and no sentence

### Requirement: An agent learns nothing else about the desktop

The state SHALL be the only fact about the desktop `open_desktop` gives an agent: no failure detail, command, display number, controller, frame, clipboard content or input. `open_desktop` itself SHALL NEVER turn the desktop on or off, start its setup, or ask the host to examine it again. The tab it opens SHALL behave as a tab the user opened by hand: like one, it takes control on the window's own connection when nobody holds it.

#### Scenario: Desktop failed to start

- **WHEN** an agent calls `open_desktop` while the desktop is `failed` with a reason
- **THEN** the result carries state `failed` and the server's sentence, and not the reason

### Requirement: open_desktop is offered only where a desktop is

`open_desktop` SHALL be available only on a server that offers the server desktop. On any other server, `get_mcp_capabilities` SHALL report it unavailable, and a call SHALL fail with `unsupported_op` before the permission policy is evaluated, opening nothing. When the agent's client is not showing the server the agent runs on, the call SHALL fail with `renderer_unavailable` and open nothing.

#### Scenario: Server without a desktop

- **WHEN** an agent in a terminal of Terminay Desktop's embedded server calls `open_desktop`
- **THEN** the call fails with `unsupported_op`, no permission prompt is shown, and no tab opens

#### Scenario: Capabilities on a server without a desktop

- **WHEN** an agent on a server without the server desktop calls `get_mcp_capabilities`
- **THEN** `open_desktop` is listed as unavailable

## MODIFIED Requirements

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
- `open_desktop` opens a server desktop tab, as Opening the server desktop
  describes.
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

#### Scenario: Closing a desktop tab

- **WHEN** an agent calls `close_tab` with the tab id `open_desktop` returned
- **THEN** the desktop tab closes on the agent's client and the desktop itself keeps running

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

A tab's kind SHALL be `terminal`, `file` for a file viewer, `folder` for a
folder view, `desktop` for a server desktop tab, or `other`.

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

#### Scenario: A desktop tab beside a terminal

- **WHEN** a folder shows a terminal and a server desktop tab the user opened by hand, and an agent calls `get_layout`
- **THEN** the desktop tab is listed with kind `desktop` and no terminal handle
