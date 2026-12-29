# file-explorer-and-folder-tabs Specification

## Purpose

Expose each project's root folder in a resizable Files pane in the Explorer
sidebar group and open directories as dockable Folder tabs, with all listing,
search, mutation, watching, preview classification, and Markdown task
aggregation authorized and executed by the Terminay Server that owns the
project.

## Requirements

### Requirement: Explorer pane and project root presentation

The Explorer SHALL watch the project root and SHALL support refresh,
collapse/expand, configurable default visibility and width, and Git new/modified
decoration. Files and Git SHALL share the Explorer sidebar group; Documentation
and Agents SHALL occupy their own groups.

#### Scenario: Explorer shows the project root

- **WHEN** a project with a valid root is open
- **THEN** the Explorer presents that root's tree with refresh and
  collapse/expand controls
- **AND** entries carry Git new/modified decoration

#### Scenario: Configured default visibility and width apply

- **WHEN** the Explorer is first shown for a project
- **THEN** it opens at its configured default visibility and width

### Requirement: Watch-driven refresh of tree and Git decoration

A server-owned filesystem watch event SHALL refresh both the affected directory
and its Git decorations. External edits MUST NOT wait for the slower Git status
reconciliation poll. Watch updates SHALL cope with atomic saves, rename and
delete events, and temporarily unavailable paths.

#### Scenario: External edit updates decorations immediately

- **WHEN** a file is changed outside Terminay and the server publishes a watch
  event for it
- **THEN** the affected directory listing and its Git decorations both refresh
  from that same delivery

#### Scenario: Atomic save is not mistaken for deletion

- **WHEN** an editor writes a file through a rename-based atomic save
- **THEN** the Explorer reflects the updated file rather than a removed entry

#### Scenario: External change preserves unrelated state

- **WHEN** a file changes externally while an unrelated entry is selected
- **THEN** the change becomes visible without losing that selection and without
  opening a duplicate tab

### Requirement: A superseded or failed watch attempt leaves no watch running

The Explorer SHALL keep exactly one watch for each folder it shows. When a folder
is hidden, or the Explorer closes, before that folder's watch has started or its
subscription has returned, the Explorer SHALL stop that watch and release that
subscription. When subscribing to a watch that was started fails, the Explorer
SHALL stop that watch. No watch for a folder that is not shown, and no watch left
by a failed subscription, SHALL remain running.

#### Scenario: Another folder is expanded while a watch is starting

- **WHEN** a folder's watch is still being subscribed and another folder is then
  expanded
- **THEN** the first folder keeps the watch that is starting
- **AND** each expanded folder has exactly one watch

#### Scenario: A folder is collapsed while its watch is starting

- **WHEN** a folder is expanded and then collapsed before its watch subscription
  returns
- **THEN** the watch started for it is stopped and its subscription released
- **AND** no watch remains for that folder

#### Scenario: A subscription fails

- **WHEN** subscribing to a watch that was started for a folder fails
- **THEN** that watch is stopped
- **AND** no watch remains for that folder

### Requirement: Expanding or collapsing a folder disturbs no other folder

Expanding or collapsing a folder in the Explorer SHALL start or stop that
folder's watch, and those of the expanded folders inside it, and no other. It
SHALL NOT list any other folder again. A folder that already has rows SHALL keep
them, with no loading line, while it is read again. A folder inside a collapsed
folder SHALL NOT be watched, and SHALL be read again when it is next shown.

#### Scenario: One folder among several is toggled

- **WHEN** several folders are expanded and the user expands or collapses another
- **THEN** only that folder's watch is started or stopped, and only that folder is
  listed
- **AND** no other folder's rows move or show a loading line

#### Scenario: An expanded folder inside a collapsed one

- **WHEN** a folder holding an expanded folder is collapsed and later expanded
- **THEN** neither is watched while it is collapsed
- **AND** both are watched and read again once shown

#### Scenario: The tree is reloaded

- **WHEN** the user presses Reload with folders expanded
- **THEN** every row stays in place while the folders are read again

### Requirement: A folder that has gone leaves the tree quietly

When the server reports that a folder below the Explorer's root is not there, the
Explorer SHALL read that folder's parent again and SHALL NOT raise a workspace
failure. A folder its parent no longer lists SHALL leave the tree and SHALL NOT be
requested or watched again. A folder its parent still lists SHALL say in its own
place in the tree that it cannot be found. A missing root SHALL be reported as an
Explorer failure. A folder replaced on disk under the same name SHALL be watched
afresh.

#### Scenario: An expanded folder is deleted

- **WHEN** an expanded folder is deleted outside Terminay and the user then
  expands or collapses other folders
- **THEN** the deleted folder and everything under it are gone from the tree
- **AND** no request is made for it and no failure appears above the workspace

#### Scenario: A folder is expanded just after it was deleted

- **WHEN** the user expands a folder that no longer exists
- **THEN** its row is removed and no failure appears above the workspace

#### Scenario: The parent still lists the folder

- **WHEN** a folder cannot be found but its parent still lists it
- **THEN** the tree says so under that folder's row

#### Scenario: The root is missing

- **WHEN** the Explorer's root cannot be found
- **THEN** a bounded Explorer failure is reported

#### Scenario: A folder is replaced on disk

- **WHEN** an expanded folder is deleted and made again under the same name
- **THEN** its new contents are listed and its watch is started again

### Requirement: A superseded or failed task-view watch attempt leaves no watch running

A Folder tab's Tasks view SHALL keep exactly one server-owned watch per task
directory, naming the project root as the empty resource. A watch whose attempt
is superseded or cleaned up before its subscription returns, and a watch whose
subscription fails, SHALL be stopped and its subscription released. A directory
whose watch cannot be established SHALL get at most one catch-up rescan and
SHALL NOT be rescanned on a timer.

#### Scenario: The watched task directories change while a watch is starting

- **WHEN** a task directory's watch is still being subscribed and a rescan then
  reports a set of task directories without it
- **THEN** the watch the superseded attempt started is stopped and its
  subscription released
- **AND** each task directory in the new set has exactly one watch

#### Scenario: A rescan keeps a directory whose watch is starting

- **WHEN** a task directory's watch is still being subscribed and a rescan then
  reports a set of task directories that still includes it
- **THEN** the watch the superseded attempt started is stopped
- **AND** that directory has exactly one watch

#### Scenario: The Tasks view is left while a watch is starting

- **WHEN** the Folder tab switches away from the Tasks view before a task
  directory's watch has started or its subscription has returned
- **THEN** that watch is stopped and its subscription released
- **AND** no task-view watch remains

#### Scenario: The Folder tab closes while a watch is starting

- **WHEN** the Folder tab is closed before a task directory's watch subscription
  returns
- **THEN** that watch is stopped and its subscription released
- **AND** no task-view watch remains

#### Scenario: A task-view watch subscription fails

- **WHEN** subscribing to a watch that was started for a task directory keeps
  failing
- **THEN** each watch started for it is stopped
- **AND** the Folder tab rescans its tasks once, not repeatedly

#### Scenario: The server reports a task-view watch unavailable

- **WHEN** the server reports a task directory's watch unavailable, again after
  every rescan
- **THEN** the Folder tab rescans its tasks once, not repeatedly

#### Scenario: A subscription fails after its attempt was superseded

- **WHEN** a task directory's watch subscription fails after a rescan
  superseded the attempt that started it
- **THEN** that watch is stopped
- **AND** the failure schedules no further rescan

#### Scenario: The Folder tab shows the project root

- **WHEN** the Folder tab's folder is the project root and shows Tasks
- **THEN** its root watch is started for the empty resource

### Requirement: Reveal in OS requires an opaque reveal token

**Reveal in OS** SHALL be shown only when the selected server issues an opaque
reveal token and the client host advertises the matching native capability. A
canonical or absolute server path MUST NOT be sent to the client host as a
reveal request.

#### Scenario: No reveal token available

- **WHEN** the server issues no reveal token for a selection, or the client host
  advertises no matching native capability
- **THEN** file, folder, and task-row menus omit **Reveal in OS**
- **AND** no raw-path host bridge fallback is offered

#### Scenario: Reveal with a token

- **WHEN** the server issues an opaque reveal token and the host advertises the
  capability
- **THEN** the menu offers **Reveal in OS** and the client passes only that
  opaque token to the host

### Requirement: Server-side path scoping for filesystem operations

Filesystem operations SHALL execute in Terminay Server and SHALL validate the
requested path against the intended project and root scope. Navigation SHALL
remain scoped to the selected project root and MUST NOT grant the renderer
arbitrary filesystem access.

#### Scenario: Out-of-scope path is rejected

- **WHEN** a client requests a path outside the intended project root scope
- **THEN** the server rejects the request before touching the filesystem

#### Scenario: Renderer holds no filesystem authority

- **WHEN** the client renders listing, search, or mutation results
- **THEN** it does so through the application protocol and uses no browser or
  Electron filesystem authority

### Requirement: Root reconciliation uses the hydrated server root

While a project root update is reconciling into the renderer, Explorer path
calculations SHALL use the latest hydrated server root. A stale client root MUST
NOT be relativized into a traversal request against the new server root.

#### Scenario: Root change in flight

- **WHEN** a project root update has not yet reconciled into the renderer
- **THEN** Explorer path calculations use the latest hydrated server root
- **AND** no traversal request derived from the stale root is issued

### Requirement: Folder tab presentations

Folder tabs SHALL offer tree, list, thumbnail, and gallery presentations with
navigation, sorting, metadata, and image-aware previews.

#### Scenario: Switching presentation mode

- **WHEN** the user selects the thumbnail or gallery presentation in a Folder
  tab
- **THEN** the directory is presented in that mode with image-aware previews

#### Scenario: Sorting and metadata

- **WHEN** the user sorts a Folder tab
- **THEN** entries reorder and continue to show their metadata

### Requirement: Markdown task surfaces

Markdown tasks SHALL be available both for one file and recursively for a
folder. The task surfaces SHALL parse checkboxes, expose progress, filter,
search, and grouping views, and SHALL honour the configured ignored-directory
patterns. A rendered task label SHALL NOT navigate the workspace or change its
location: a credential-free HTTP or HTTPS link in a task label SHALL open
through the normal external-link policy, and every other link SHALL open
nothing.

#### Scenario: Folder task view

- **WHEN** the user opens Markdown tasks for a folder
- **THEN** tasks are aggregated recursively with progress, filter, search, and
  grouping views
- **AND** configured ignored directories are excluded

#### Scenario: Single-file task view

- **WHEN** the user opens Markdown tasks for one file
- **THEN** its checkbox tasks and progress are presented

#### Scenario: External link in a task label

- **WHEN** a user activates a credential-free HTTP or HTTPS link in a rendered task label
- **THEN** it opens through the normal external-link policy
- **AND** the workspace does not navigate

#### Scenario: Task label link that is not an external URL

- **WHEN** a user activates a link in a rendered task label that is not a credential-free HTTP or HTTPS URL, such as a relative reference or a `mailto:` link
- **THEN** nothing opens and the workspace stays on the task surface

#### Scenario: Task label link that carries credentials

- **WHEN** a user activates a link in a rendered task label whose URL carries a username or password
- **THEN** nothing opens and the workspace stays on the task surface

#### Scenario: Fragment or empty link in a task label

- **WHEN** a user activates a fragment link or a link with no destination in a rendered task label
- **THEN** the link is intercepted and the workspace's location does not change

#### Scenario: Middle-click or modifier-click on a task label link

- **WHEN** a user activates a link in a rendered task label with a middle click, or a primary click with Ctrl, Cmd, or Shift held
- **THEN** it is intercepted like a primary click and does not open a new window at the application origin

#### Scenario: Right-click on a task label link

- **WHEN** a user right-clicks a link in a rendered task label
- **THEN** no link is opened and the context menu is unaffected

### Requirement: Project-owned sidebar presentation state

Every project SHALL own its sidebar width, pane ordering, collapse state,
dimensions, and supported pane navigation state. This presentation state SHALL
persist with the project in the server-owned workspace and MUST NOT alter
project files or another project's sidebar. Sidebar visibility SHALL be a
device-local preference keyed by the selected server and project.

#### Scenario: Sidebar width persists with the project

- **WHEN** the user resizes a project's sidebar and reconnects from another
  client
- **THEN** that project's sidebar width, pane ordering, and collapse state are
  restored from server-owned workspace state

#### Scenario: Visibility stays device-local

- **WHEN** the user opens or closes Explorer on one device
- **THEN** another device's presentation for the same server and project is
  unchanged

### Requirement: Bounded directory catalog, search, and size traversal

The server catalog SHALL expose project-relative bounded directory pages,
filename search, non-following folder-size traversal, and create, rename, and
delete commands. Ordinary files and directories MAY reuse the contained listing
metadata the server already holds so a tree does not re-stat every child, and an
entry whose directory read already reports whether it is a symbolic link SHALL
be described from that report rather than probed again. Symlink children SHALL
still be canonicalized; an accessible symlink SHALL
report the kind it resolves to, so a link to a directory is presented as a
folder, and escaped symlinks SHALL be reported as inaccessible metadata and MUST
NOT be traversed. A symlink MUST NOT be renamed or written through. Deleting a
symlink SHALL remove the link itself and MUST NOT follow or remove its target;
the link SHALL be addressed through its canonicalized parent so a path whose
parent chain leaves the project is still rejected. Search and size traversal
SHALL enforce entry, depth, and byte caps, honour ignored-directory patterns,
and accept cancellation. Listing, search, and size traversal SHALL skip
entries whose names contain a literal backslash and continue processing
addressable entries within their bounds. Listing totals and pagination
SHALL exclude those entries. Recursive traversal SHALL skip an omitted
directory's contents and count the omitted entry toward its traversal budget.

#### Scenario: Escaped symlink

- **WHEN** a directory contains a symlink resolving outside the project scope
- **THEN** it is reported as inaccessible metadata and is not traversed

#### Scenario: Symlink to a directory

- **WHEN** a directory contains an accessible symlink to a directory
- **THEN** the entry reports the directory it resolves to and is presented as a
  folder

#### Scenario: Deleting a symlink

- **WHEN** a symlink inside the project is deleted, including one pointing
  outside it
- **THEN** the link is removed and its target is left intact

#### Scenario: Deleting through an escaping parent

- **WHEN** a delete names a path whose parent chain resolves outside the project
- **THEN** the server rejects it before touching the filesystem

#### Scenario: Cancelled search

- **WHEN** a filename search or folder-size traversal is cancelled
- **THEN** the traversal stops and returns without exceeding its entry, depth,
  or byte caps

#### Scenario: Link-ness already known from the directory read

- **WHEN** a directory read reports that an entry is not a symbolic link
- **THEN** the entry is described without an additional link probe
- **AND** the entry is still reported with its canonical kind and metadata

#### Scenario: Link-ness not reported by the directory read

- **WHEN** a directory read does not report whether an entry is a symbolic link
- **THEN** the catalog determines link-ness itself before describing the entry

#### Scenario: Folder entry with a literal backslash

- **WHEN** a POSIX folder contains files and a directory with literal backslashes in their names alongside addressable files
- **THEN** listing the folder counts and paginates only the addressable entries
- **AND** project search still returns matching addressable paths elsewhere in the project and skips descendants of the omitted directory
- **AND** the catalog size walk counts only addressable file bytes

### Requirement: Creating a file works for every name and gets the default mode

Creating a file from the file explorer SHALL succeed for every file name the filesystem accepts, and SHALL leave no temporary file beside it. A created file SHALL get the permissions a newly created file gets for the server's user: read and write for everyone, less the server's umask.

#### Scenario: Creating a file with a name near the platform's limit

- **WHEN** a user creates a file whose name is 240 bytes long
- **THEN** the file is created with its content and no temporary file is left beside it

#### Scenario: Created file mode follows the umask

- **WHEN** a user creates a file on a server whose umask is 022
- **THEN** the file's mode is 0644

### Requirement: Content-free preview metadata

The catalog SHALL expose content-free preview metadata for a canonical file. It
SHALL inspect only a bounded prefix to classify Markdown, image, PDF, text, and
binary content, report safe edit and view capabilities, and select a bounded
large-file fallback without returning file bytes.

#### Scenario: Classifying a large binary file

- **WHEN** preview metadata is requested for a large binary file
- **THEN** only a bounded prefix is inspected, the file is classified as binary
  with a bounded large-file fallback, and no file bytes are returned

### Requirement: Bounded recursive Markdown task aggregation

Recursive Markdown task aggregation SHALL be server-owned. It SHALL canonicalize
each project-relative child before reading, skip configured ignored directories
and symlinks, skip entries whose names contain a literal backslash and their descendants, parse
checkbox tasks outside fenced code, and return heading and file metadata with deterministic progress statistics. Traversal, decoded bytes,
files, labels, and task output SHALL be bounded; ranged reads SHALL be
sequential and cancellable. The application protocol SHALL carry the complete
bounded aggregate outside the small JSON envelope, so normal folder task views
are not capped to a preview-sized partial result. Only an explicit traversal,
byte, file, label, task, or cancellation bound MAY mark the result partial.

#### Scenario: Checkboxes inside fenced code are ignored

- **WHEN** a Markdown file contains a checkbox line inside a fenced code block
- **THEN** it is not parsed as a task

#### Scenario: Normal folder aggregate is complete

- **WHEN** a folder task view is aggregated within all bounds
- **THEN** the complete aggregate is delivered outside the small JSON envelope
  and is not marked partial

#### Scenario: Bound reached

- **WHEN** a traversal, byte, file, label, task, or cancellation bound is reached
- **THEN** the result is marked partial and remains responsive

#### Scenario: Task scan encounters a name with a literal backslash

- **WHEN** a POSIX folder contains a Markdown file and a subfolder with literal backslashes in their names alongside addressable Markdown files
- **THEN** aggregation counts each omitted entry toward its traversal budget and returns the tasks from the addressable Markdown files without entering the omitted subfolder

### Requirement: Server-owned watch delivery

A watch subscription SHALL be keyed by the server, project, canonical
project-relative resource, and client subscription, and MUST NOT be keyed by an
Electron `webContentsId`. Host filesystem adapters SHALL publish small metadata
and revision facts, while clients fetch content through the bounded file-session
read contract. The server SHALL deduplicate repeated watcher facts, paginate
event batches, cancel subscriptions when their client disconnects, and collapse
an overflowing queue to an explicit resync event. After a resync, the client
SHALL request a fresh bounded tree or file snapshot before applying later
events.

#### Scenario: Client disconnects

- **WHEN** a subscribing client disconnects
- **THEN** its watch subscriptions are cancelled

#### Scenario: Watch queue overflows

- **WHEN** a watch queue overflows
- **THEN** the server collapses it to an explicit resync event
- **AND** the client requests a fresh bounded snapshot before applying later
  events

#### Scenario: Repeated watcher facts

- **WHEN** an adapter reports the same watcher fact repeatedly
- **THEN** the server deduplicates it and paginates the resulting event batches

### Requirement: Server-owned filesystem ownership

Filesystem listing, search, mutation, watch, and folder-task aggregation SHALL
run on the server that owns the project, authorized by Terminay Server.
Canonical paths and roots SHALL be interpreted only by that server, and the
Explorer MUST NOT interpret or watch a path itself.

#### Scenario: Explorer operation is server-executed

- **WHEN** the Explorer lists, searches, mutates, watches, or aggregates folder
  tasks
- **THEN** the operation runs on the server that owns the project, authorized by
  Terminay Server
- **AND** canonical paths and roots are interpreted only by that server

#### Scenario: Disconnect preserves state

- **WHEN** the connection to the server drops
- **THEN** project state and dirty drafts are preserved
- **AND** ambiguous mutations are not blindly retried

### Requirement: Explorer entry actions and project root selection

Users SHALL be able to open files and folders, drag them to the tab area,
create, rename, and delete entries, copy paths, and set a project root from a
terminal working directory. The set-root shortcut SHALL validate the working
directory on the server that owns the selected project.

A mouse or pen press on an Explorer entry SHALL start a drag as soon as the
pointer moves. A touch press SHALL NOT start a drag until the touch has been
held on the entry, without moving, for one second; a touch that moves before
then SHALL scroll the Explorer instead. Once a touch hold has armed a drag, the
Explorer SHALL show that the entry is armed, and moving the touch SHALL drag the
entry without scrolling the Explorer. Releasing an armed touch without moving
SHALL open that entry's context menu at the touch point. The platform's own
touch long-press menu SHALL NOT open on an Explorer entry.

#### Scenario: Set root from a terminal cwd

- **WHEN** the user sets the project root from the working directory of a
  terminal
- **THEN** the path is validated on the server that owns the selected project

#### Scenario: Drag an entry to the tab area

- **WHEN** the user drags an Explorer entry onto the tab area
- **THEN** that file or folder opens as a tab

#### Scenario: Touch and move within one second scrolls

- **WHEN** the user touches an Explorer entry and moves the touch before one
  second has passed
- **THEN** the Explorer scrolls with the touch
- **AND** no entry drag starts and no entry is opened

#### Scenario: Touch held still for one second then moved drags the entry

- **WHEN** the user touches an Explorer entry, holds it still for one second,
  and then moves the touch
- **THEN** the entry is dragged with the touch and the Explorer does not scroll
- **AND** releasing over the tab area opens that file or folder as a tab

#### Scenario: Touch held still for one second then released opens the context menu

- **WHEN** the user touches an Explorer entry, holds it still for one second,
  and releases without moving
- **THEN** that entry's context menu opens at the touch point
- **AND** the entry is not opened

#### Scenario: Quick tap still activates the entry

- **WHEN** the user taps an Explorer entry and releases before one second
  without moving
- **THEN** the entry is activated exactly as a mouse click activates it

#### Scenario: Mouse press and move drags immediately

- **WHEN** the user presses an Explorer entry with a mouse and moves it
- **THEN** the entry drag starts without any hold delay

### Requirement: Bounded typed Explorer failure reporting

When a filesystem query fails, the server SHALL return a bounded typed protocol
error rather than a generic dispatcher failure. The Explorer SHALL keep its last
successful tree while a refresh fails, and SHALL clear its own visible failure
once a later refresh succeeds. An unrelated feature failure SHALL remain
visible.

#### Scenario: Distinguishable failure causes

- **WHEN** a missing project binding, vanished folder, rejected path, or
  unexpected directory-read failure occurs
- **THEN** each produces a distinguishable bounded Explorer failure
- **AND** none renders only `query failed`

#### Scenario: Failed refresh followed by a successful refresh

- **WHEN** an Explorer refresh fails and a later refresh succeeds
- **THEN** the tree is retained throughout the failure
- **AND** only the stale Explorer failure notice is removed

### Requirement: Per-operation canonical project root

A filesystem operation SHALL canonicalize the project root once and resolve
every path it handles against that one canonical root. It MUST NOT
re-canonicalize the root for each entry, path, or result it produces. Each new
operation SHALL canonicalize the root again, so a root that is moved, replaced,
or made non-canonical between two operations is detected by the next one and its
sessions fail closed. A canonical root MUST NOT be carried across operations,
and a supplied root MUST still be containment-checked against every path
resolved beneath it.

#### Scenario: One listing, one root canonicalization

- **WHEN** the catalog lists a directory of many entries
- **THEN** the project root is canonicalized once for that listing
- **AND** the number of path canonicalizations stays proportional to the number
  of entries rather than to a multiple of it

#### Scenario: Root replaced between operations

- **WHEN** a project root is replaced after one operation has completed and
  another operation is then issued against the same session
- **THEN** the later operation canonicalizes the root again and fails closed
  rather than answering from the root the earlier operation resolved

#### Scenario: Containment still applies beneath a supplied root

- **WHEN** an operation resolves an entry against a root it has already
  canonicalized
- **THEN** the resolved path is still checked for containment within that root
- **AND** a path resolving outside it is rejected

### Requirement: The explorer is undisturbed by unrelated workspace changes

A folder's explorer tree, its expanded directories, its file watches, and its Git decoration SHALL be reloaded only when that folder's root, its project, or its connection changes, when a watch reports a change, or when a person asks. A workspace change that leaves those the same SHALL NOT clear or re-list the tree, close or re-open a watch, re-make the Git status subscription, or ask the server to measure Git.

#### Scenario: A terminal's title changes

- **WHEN** a terminal's displayed title changes while a folder's explorer is open
- **THEN** the tree keeps its listing and expanded directories, no directory is listed, no watch is re-opened, and no Git measurement is requested

#### Scenario: A panel changes in the same project

- **WHEN** a terminal in the explorer's own project is renamed, moved between folders, or closed
- **THEN** the explorer tree is not re-listed and no Git measurement is requested

#### Scenario: The root changes

- **WHEN** the folder's root changes
- **THEN** the tree is listed again from the new root and Git is measured for it

### Requirement: Sidebar panes of a project with no root folder

For a project with no root folder, the Explorer, Git, and Documentation panes SHALL each show a "No root folder" state that offers to open a folder, and SHALL issue no filesystem, watch, Git, or Documentation query for that project. Opening a folder from that state SHALL open the server-side folder browser and, once a folder is chosen, the project SHALL take it as its root. The Agents pane and terminal-scoped features SHALL work as for any project. A project awaiting a start choice SHALL show no sidebar content.

#### Scenario: Explorer of a no-root project

- **WHEN** a project with no root folder is shown
- **THEN** the Explorer shows "No root folder" with an action to open a folder, and no directory listing or watch is requested

#### Scenario: Git and Documentation of a no-root project

- **WHEN** the Git or Documentation pane of a project with no root folder is shown
- **THEN** it shows "No root folder" rather than "Not a git repository" or an error, and issues no query

#### Scenario: Opening a folder from the empty state

- **WHEN** the user chooses to open a folder from a no-root pane and picks a folder
- **THEN** the project's root becomes that folder and the Explorer, Git, and Documentation panes present it

#### Scenario: Sidebar while awaiting a start choice

- **WHEN** a project awaits a start choice
- **THEN** its sidebar shows no Explorer, Git, Documentation, or Agents content

### Requirement: A folder tab has a page header and fits a phone
A folder tab SHALL open under a page header with the folder's name, its path, its counts and Refresh. From 600px its views SHALL be tabs. Under 600px the views SHALL be a View menu and Refresh SHALL be under More, so nothing is cut off. Loading, an empty folder and a failure SHALL be the shared placeholder, empty state and banner. The tree, list, thumbnail and gallery themselves SHALL be unchanged.

#### Scenario: A folder on a phone
- **WHEN** a folder tab is 390px wide
- **THEN** its name, a View menu and More fit on one row and the page does not scroll sideways

### Requirement: Panes keep their rows and use shared states
The Explorer, Documentation and Changes panes SHALL keep their rows, indent, drag and drop and keyboard. What they say when empty, loading or failed SHALL use the shared parts at the size of a row, and their colours SHALL be the shared tokens, with Git's file-state colours kept.

#### Scenario: A folder that is not a repository
- **WHEN** the Changes pane shows a folder with no repository
- **THEN** it says so in one sentence, in the shared empty state

### Requirement: The name dialog says when the name is missing
The dialog for a new file, a new folder or a rename SHALL use the shared field and buttons. Its button SHALL always be pressable, and pressing it with no name SHALL say "Enter a name." on the field and keep focus there.

#### Scenario: Creating a file with no name
- **WHEN** a user presses Create with the name empty
- **THEN** the field says Enter a name. and no file is made

### Requirement: Directory listings belong to the tree load that requested them

A Folder tab's tree SHALL treat each directory listing as belonging to the tree
load that requested it. When the tree is replaced while a directory expansion is
still in flight, the older listing MUST NOT be merged into the newer tree,
whether it resolves or fails. Re-expanding a folder that already holds loaded
children SHALL keep those children rather than reset them.

#### Scenario: Refresh while a directory expansion is in flight

- **WHEN** the user expands a folder and, before its listing resolves, the tree
  is refreshed and its root is listed again
- **THEN** the in-flight listing is discarded and no child from the replaced
  tree load appears under the refreshed tree

#### Scenario: Navigation while a directory expansion is in flight

- **WHEN** the user expands a folder and, before its listing resolves, the tree
  moves to another folder
- **THEN** the in-flight listing is discarded and no child from the replaced
  tree load appears under the new folder's tree

#### Scenario: A superseded expansion fails after the tree is replaced

- **WHEN** a directory expansion is still in flight when the tree is refreshed,
  and its listing then fails
- **THEN** no load error from the superseded expansion appears in the refreshed
  tree

#### Scenario: Re-expanding a folder that already has children

- **WHEN** the user collapses and expands a folder whose children were already
  loaded
- **THEN** the loaded children are kept, and no listing issued by the
  re-expansion replaces them

### Requirement: Observation targets stay inside the observed root

On every server host, embedded in Terminay Desktop or standalone, a file watch
or folder-size request SHALL resolve its target through the canonical resolver
of the project, or of the linked folder the request names, before any
filesystem call on that target. A target that resolves outside that root,
including through a symlink anywhere in its path, SHALL NOT be read, listed or
watched: its watch start SHALL be answered and reported `unavailable`, and its
folder-size job SHALL end `failed`.

#### Scenario: Folder size of a symlink out of the project

- **WHEN** a project contains `link` pointing at a directory outside the project
  and a client asks for the folder size of `link`
- **THEN** the folder-size job ends `failed`
- **AND** no file or directory outside the project is counted

#### Scenario: Watching a symlink out of the project

- **WHEN** a project contains `link` pointing at a directory outside the project
  and a client starts a watch on `link`
- **THEN** the watch is reported `unavailable`
- **AND** no change to a file outside the project is published to any client

#### Scenario: A path through an escaping symlink

- **WHEN** a client asks for the folder size of, or watches, `link/sub` where
  `link` points outside the project
- **THEN** the request is refused as for `link` itself

#### Scenario: Escaping symlink in a linked folder

- **WHEN** a linked folder contains a symlink pointing outside that folder's
  root and a client names the folder and that symlink in a folder-size request
- **THEN** the folder-size job ends `failed`

#### Scenario: Symlink to a directory inside the project

- **WHEN** a project contains a symlink to one of its own directories and a
  client asks for that symlink's folder size
- **THEN** the server sizes the directory the link resolves to

### Requirement: Folder-size jobs are bounded on every host

A `files.folder-size` job SHALL NOT follow a symlink it meets beneath its
target, SHALL size a file target as that one file, and SHALL end `failed` once
it has listed more directories than the server's folder-size directory cap.
The cap SHALL be the same on every server host.

#### Scenario: Folder size over the directory cap

- **WHEN** a folder-size job lists more directories than the server's
  folder-size directory cap
- **THEN** the traversal stops and the job ends `failed`

#### Scenario: Symlink beneath the sized folder

- **WHEN** a sized folder contains a symlink
- **THEN** the job neither descends into nor counts the link's target

#### Scenario: Folder size of a file

- **WHEN** a client asks for the folder size of a file inside the project
- **THEN** the job completes with one file, no directories, and that file's
  size

### Requirement: A directory listing shows every item up to its limit

The Explorer and Folder tabs SHALL show every listable item of a directory,
reading every page the server offers, up to 5,000 items. Ignored entries are
not listable. The Folder tab header SHALL count the files and folders shown.

#### Scenario: A directory longer than one page

- **WHEN** a directory holding 302 files is expanded in the Explorer or opened
  in a Folder tab
- **THEN** all 302 are shown and the Folder tab header reads "302 files · 0
  folders"
- **AND** no note is shown

#### Scenario: A directory of exactly the limit

- **WHEN** a directory holds exactly 5,000 items
- **THEN** all are shown and no note is shown

#### Scenario: A later page fails

- **WHEN** reading a page after the first fails
- **THEN** the listing fails as a whole and no partial directory is shown

#### Scenario: Opening a shell beside a large directory

- **WHEN** the client only asks whether a path is a directory
- **THEN** it reads a single page

### Requirement: A listing cut short at the limit says so

A directory holding more than 5,000 items SHALL show the first 5,000 in listing
order with a note of how many are shown and how many the directory holds: after
the items in the Explorer and under a tree's subfolder, and above the items for
a Folder tab's own directory. When it is the Folder tab's own directory, the header SHALL give the
directory's total items. Where the server reports no total, the note and header
SHALL NOT state one.

#### Scenario: A directory past the limit

- **WHEN** a directory holding 5,002 items is expanded in the Explorer or opened
  in a Folder tab
- **THEN** 5,000 are shown, with "Showing the first 5,000 of 5,002 items."
- **AND** the Folder tab header reads "5,002 items"

#### Scenario: A subfolder of a Folder tab past the limit

- **WHEN** a subfolder past the limit is expanded in a Folder tab's tree
- **THEN** the note follows that subfolder's items
- **AND** the header still describes the tab's own directory

#### Scenario: A server that reports no total

- **WHEN** a listing is cut short and its page carries no total
- **THEN** the note reads "Showing the first 5,000 items." and the header reads
  "5,000+ items"
