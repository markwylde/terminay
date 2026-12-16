## ADDED Requirements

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
