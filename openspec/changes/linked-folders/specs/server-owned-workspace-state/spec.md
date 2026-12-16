## MODIFIED Requirements

### Requirement: Canonical workspace objects

A **server** SHALL be one workspace, trust, persistence, and extension authority
with one data root, and SHALL execute every project it owns on its own machine. A
**workspace view** SHALL be a server-owned logical grouping of projects
presentable as an Electron native window or an in-browser view or tab. A
**project** SHALL have a stable id, a server-validated root folder or an explicit no-root state,
name, colour, icon, optional default shell-profile id, sidebar layout, and an
ordered list of folders. A **folder** SHALL have a stable id, project ownership,
a name, a kind, an optional link to one worktree of the project's repository,
ordered panels, and logical layout. A **panel** SHALL have a stable id, type,
project and folder ownership, presentation metadata, and type-specific state.

#### Scenario: A project root is a path on the server

- **WHEN** a project is persisted
- **THEN** its root is stored as a folder on the server's filesystem and no
  credentials or connection configuration are stored in workspace state

#### Scenario: Project fields survive a reconnect

- **WHEN** a fresh client connects
- **THEN** it receives each project's id, root, name, colour, icon, default
  shell-profile reference, sidebar layout, and ordered folders, and each
  folder's id, name, kind, worktree link, ordered panels, and logical layout,
  from the server

#### Scenario: A folder link is a server fact

- **WHEN** a linked folder is persisted
- **THEN** its link identifies a worktree the server itself listed for the
  project's repository, and no client-supplied path is stored as a folder root

### Requirement: Server-persisted state inventory

The server SHALL persist and publish ordered workspace views and their project
membership; projects, roots, start state, names, colours, icons, default
shell-profile references, and sidebar layout configuration; the server's recent
project folders; each project’s ordered folders, their names, kinds, worktree links,
and pending capture offers; logical panel layout, splits, order, notes, and
appearance for each folder;
terminal identity, lifecycle, metadata, bounded output position, activity, and
recording state; file and folder navigation and modes where they are part of the
shared workspace; settings affecting shells, project services, terminal
behaviour, recording, remote exposure, agents, AI providers, macros, and server
automation; macros, workflow templates, and server-held secrets; authoritative agent and activity
state and acknowledgement; the app window records and workflows of terminal
sessions that are running; paired devices, public device keys, exposure state,
and audit records; and schema and revision metadata needed for safe migration
and resync.

#### Scenario: Fresh client rebuilds the workspace

- **WHEN** a project with terminal, file, and folder panels is reopened from a
  fresh client
- **THEN** it reconnects using only server state

#### Scenario: App windows of a running terminal are kept

- **WHEN** the server restarts while a terminal session that owns app windows
  keeps running
- **THEN** the server publishes that session's windows again from what it
  persisted

#### Scenario: Agent and activity state is authoritative on the server

- **WHEN** a client queries agent or activity state
- **THEN** the server's authoritative state and acknowledgement are returned

#### Scenario: A project awaiting a start choice survives a fresh client

- **WHEN** a project awaits a start choice and a fresh client connects
- **THEN** that client shows the project's start chooser and the server's recent project folders

#### Scenario: A running terminal's workflow is kept

- **WHEN** the server restarts while a terminal session that has a workflow keeps running
- **THEN** the server publishes that session's workflow again from what it persisted

### Requirement: Excluded from the persistence contract

The persistence contract MUST NOT include unbounded terminal scrollback, live
PTY serialization, transient search text, open modal state, hover state,
in-progress drag geometry, which project tab, folder, or terminal panel is active in a
connected presentation, or any value taken from terminal output, including a
title a program sets.

#### Scenario: Active tab is not durable server state

- **WHEN** a client changes its active project tab or active terminal
- **THEN** no durable workspace state records that choice

#### Scenario: Program-set title is not durable server state

- **WHEN** a program sets its terminal's title
- **THEN** no durable workspace state records that title

### Requirement: Client-owned device-local state

Desktop and browser hosts SHALL keep only state inherently local to that device:
remembered server labels and non-secret connection metadata; encrypted device
keys and reconnect credentials; native window geometry and the mapping from
local windows to server and view ids; the window's composition, being its primary
connection, its set of attached connections, the workspace view attached on each
of them, and the order of the project tabs drawn from them; which project tab,
which folder, and which terminal or panel is active in each connected
presentation; the Home tabs open on the device and their arrangement; sidebar
visibility and Folders tree visibility for each server and project pair; the
Folders tree, sidebar, and Home sidebar widths, and the width of Home's
Pull Requests and Issues detail preview; transient dialogs, menus, selection, drag previews, and optimistic UI
state; hardware and host capabilities such as microphone permission; and
explicitly device-specific accessibility or input overrides. The composition and
the Home tab arrangement MUST NOT be sent to any server. Client-local state
MUST NOT be required to recover project membership, folder membership, panel
identity, or a live terminal after reconnect.

#### Scenario: Active selections differ per client

- **WHEN** two clients of the same server show different active projects,
  folders, and terminals
- **THEN** both still share the same ordered project, folder, and panel lists

#### Scenario: Recovery without client state

- **WHEN** a client reconnects with no local workspace state
- **THEN** project membership, folder membership, panel identity, and live
  terminals are recovered from the server

#### Scenario: Composition is device-local

- **WHEN** a window attaches a server, reorders its tabs, and another device
  connects to the same servers
- **THEN** the composition is stored only on the first device, no server records
  it, and the second device keeps its own composition

#### Scenario: Home tabs are device-local

- **WHEN** a device opens, arranges, and closes Home tabs
- **THEN** no server records the change and no other device's Home tabs change

#### Scenario: Detail preview width is device-local

- **WHEN** a user resizes the Home Pull Requests detail preview on one device
- **THEN** no server records the width and another device's preview keeps its
  own width

### Requirement: Folder changes are named workspace commands

Creating, renaming, reordering, and deleting a folder, moving a panel between
folders, and accepting or declining a capture offer SHALL each be a named
workspace command validated and committed by the server under the same revision,
idempotency, and conflict rules as every other workspace command. A command
SHALL be refused when it names a folder outside its project, would leave a panel
without a folder, would rename or delete General, or would delete a linked
folder whose worktree exists. A reorder SHALL be refused unless it names every
folder of the project exactly once, and SHALL be accepted for any such order,
whichever folder it places first. Folders the server creates or removes to
follow the repository's worktrees, and moves it makes to capture a terminal,
SHALL be committed through the same commands and published as ordinary revisions.

#### Scenario: Deleting General

- **WHEN** a client submits a command that deletes a project's General folder
- **THEN** the server refuses it and the workspace revision is unchanged

#### Scenario: Reordering General

- **WHEN** a client submits a reorder that names every folder of a project once and places General last
- **THEN** the server commits it as one revision and every connected client receives that order

#### Scenario: Reorder that is not the project's folders

- **WHEN** a client submits a reorder that omits a folder of the project, repeats one, or names a folder of another project
- **THEN** the server refuses it and the workspace revision is unchanged

#### Scenario: Server-made folder

- **WHEN** the server creates a linked folder for a newly observed worktree
- **THEN** every connected client receives it as an ordinary workspace revision

#### Scenario: Two devices move the same panel

- **WHEN** two devices submit conflicting folder moves for one panel
- **THEN** one commits, the other is resolved by the ordinary conflict rules, and
  both devices converge on the same folder
