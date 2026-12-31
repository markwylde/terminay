# file-viewer Specification

## Purpose

Terminay opens project files into dockable file panels that share one server-owned draft, conflict, and watch lifecycle across Preview, Text, HEX, and Diff modes, with the server owning file identity, reads, saves, and Git diff generation.

## Requirements

### Requirement: Server-owned file authority

Terminay Server SHALL own file identity, metadata, reads, saves, watches, preview sources, draft coordination, and Git diff generation. Clients SHALL render the appropriate responsive viewer through the application protocol and SHALL NOT access the filesystem directly. The Desktop host SHALL NOT offer a renderer any channel that reads, writes, watches, or diffs a file by path.

#### Scenario: Client renders through the protocol

- **WHEN** any Terminay client displays file content
- **THEN** it obtains identity, metadata, content ranges, and diffs from the server through the application protocol
- **AND** it performs no direct filesystem access of its own

#### Scenario: Local and remote clients share one contract

- **WHEN** a local desktop client and a remote browser client open the same file
- **THEN** both use the same server file contract

#### Scenario: Desktop host offers no direct file channel

- **WHEN** Terminay Desktop registers its main-process IPC handlers
- **THEN** none of them reads, writes, watches, or diffs a file by a renderer-supplied path

### Requirement: Environment-scoped file identity

The server SHALL route file identity and storage through the canonical project's environment. A file session SHALL remain bound to that environment, root, and revision. Identical path text on another machine SHALL be a different authority, and files with the same path text on different servers or project scopes SHALL NOT be the same identity.

#### Scenario: Same path text on a different environment

- **WHEN** a path with identical text exists under a different environment, server, or project scope
- **THEN** it resolves to a distinct file identity and session

#### Scenario: Cross-environment panel movement

- **WHEN** a client attempts to move a file panel across an environment boundary
- **THEN** the request is rejected

#### Scenario: Unavailable environment capability

- **WHEN** the exact environment cannot provide watch or Git capability
- **THEN** that capability degrades explicitly
- **AND** the operation never falls back to the Terminay Server filesystem

### Requirement: Opening files and folders

Double-clicking a file SHALL open it and double-clicking a directory SHALL expand or collapse it. Opening the same canonical path in the same project SHALL focus the existing panel rather than create a duplicate.

#### Scenario: Double-click a file

- **WHEN** a user double-clicks a file in the project explorer
- **THEN** a file panel opens for that canonical project path

#### Scenario: Double-click a directory

- **WHEN** a user double-clicks a directory
- **THEN** the directory expands or collapses

#### Scenario: Re-opening an already open file

- **WHEN** a user opens a canonical path that already has a panel in the same project
- **THEN** the existing panel is focused and no duplicate panel is created

### Requirement: Presentation selection for Markdown and MDX

The presentation of a Markdown (`.md`) or MDX (`.mdx`) file panel SHALL be chosen by the file type and the requested mode, never by which surface made the request. Every request SHALL either name a presentation, name a File Viewer mode, or name neither. A request that names a presentation SHALL use it. A request that names a File Viewer mode (Preview, Tasks, Text, HEX, or Diff) SHALL use the File Viewer presentation in that mode. When a new panel is opened by a request that names neither, a Markdown or MDX file SHALL use the Documentation presentation and any other file SHALL use the File Viewer presentation. When a request that names neither targets a file that already has a panel, the panel SHALL be focused and keep its current presentation. Both presentations SHALL share one canonical panel, file session, and draft; they SHALL NOT create competing file sessions or drafts.

#### Scenario: Opened from Documentation

- **WHEN** a user opens a Markdown or MDX file from the Documentation surface
- **THEN** the canonical panel uses the Documentation presentation with the same file session and draft lifecycle

#### Scenario: Opened from Explorer

- **WHEN** a user opens a Markdown or MDX file that has no panel from Explorer
- **THEN** a panel opens in the Documentation presentation

#### Scenario: Opened from a Folder tab or by drag

- **WHEN** a user opens a Markdown or MDX file that has no panel from a Folder tab, or drags it onto the tab area
- **THEN** a panel opens in the Documentation presentation

#### Scenario: Opened from a Markdown preview link

- **WHEN** a user follows a project-relative link to a Markdown or MDX file from a rendered Markdown preview
- **THEN** the linked file opens in the Documentation presentation

#### Scenario: Non-Markdown file from Explorer

- **WHEN** a user opens a file that is neither Markdown nor MDX from Explorer
- **THEN** a panel opens in the File Viewer presentation

#### Scenario: A File Viewer mode is requested

- **WHEN** a Markdown or MDX file is opened with a requested File Viewer mode, such as Diff from Git changes, Text from go-to-definition, or Tasks from a task card
- **THEN** the canonical panel uses the File Viewer presentation in that mode
- **AND** no second file session or draft is created

#### Scenario: Reopening a panel without a requested mode

- **WHEN** a Markdown file already open in the File Viewer presentation is opened again from Explorer
- **THEN** the existing panel is focused and stays in the File Viewer presentation

### Requirement: Panel workspace operations

File panels SHALL support close, focus, split, drag, reorder, and movement between server-owned workspace views. Desktop SHALL present view movement through native windows and web clients SHALL present it in-page. Panel movement SHALL preserve file identity, view mode, draft, dirty state, conflict state, and watch subscription.

#### Scenario: Moving a panel between workspace views

- **WHEN** a user moves a file panel to another server-owned workspace view
- **THEN** file identity, view mode, draft, dirty state, conflict state, and watch subscription are preserved

#### Scenario: Presenting view movement per host

- **WHEN** a desktop client moves a panel between views
- **THEN** the movement is presented through native windows
- **AND** a web client presents the same movement in-page

### Requirement: Path validation against project scope

The server SHALL validate the path against the canonical root of the project the request names and the final canonical filesystem scope before performing any file operation. It SHALL NOT resolve the project by searching open project roots, so a project nested inside another, or two projects sharing one root, never change which project validates the path. A project whose canonical root is the filesystem root (`/`) SHALL contain every path. The only file outside that scope a client can reach is the one named by a terminal-path read grant, and only through the read operations that grant allows.

#### Scenario: Path outside the project scope

- **WHEN** a client requests a path that resolves outside the exact project's canonical scope
- **THEN** the request is rejected

#### Scenario: A file in a project nested inside another

- **WHEN** a file lies under the canonical root of a project that is itself inside another open project's canonical root, and the request names the nested project
- **THEN** the request resolves to the nested project and is not rejected as outside the connected project

#### Scenario: A request naming the enclosing project

- **WHEN** a file lies inside a nested open project's canonical root and the request names the enclosing project, whose root also contains the file
- **THEN** the request resolves against the enclosing project's root

#### Scenario: A project whose root is the filesystem root

- **WHEN** a project's canonical root is `/` and a client requests a file beneath it
- **THEN** the request resolves to that project

#### Scenario: A path contained by no project

- **WHEN** a client requests a canonical path that lies under no open project's root
- **THEN** the request is rejected

### Requirement: View modes

The file viewer SHALL provide Preview, Text, HEX, and Diff modes, and Tasks for Markdown. Text and HEX SHALL be editable; Preview, Tasks, and Diff SHALL be read-only. Switching modes SHALL NOT discard a draft. When a requested mode is unavailable, Terminay SHALL show the file's default view, SHALL keep the view switcher visible, and SHALL explain why the requested mode is unavailable.

#### Scenario: Default mode

- **WHEN** a file panel opens without a requested view
- **THEN** the selected mode is the default view for the file's type

#### Scenario: Switching modes with unsaved edits

- **WHEN** a user switches between Preview, Text, HEX, and Diff while a draft exists
- **THEN** the draft is retained

#### Scenario: Requested mode unavailable

- **WHEN** a requested mode is unavailable for the file
- **THEN** Terminay shows the file's default view, keeps the view switcher visible, and explains why the requested mode is unavailable

#### Scenario: Diff requested for a text file with nothing to compare

- **WHEN** a text file is opened for its diff and no diff is available
- **THEN** the file opens in Text
- **AND** HEX is not shown

#### Scenario: Read-only modes

- **WHEN** a user attempts to edit in Preview or Diff
- **THEN** the mode accepts no edits

### Requirement: Published capability detection

The server SHALL publish normalized capabilities derived from path, metadata, bounded content inspection, project scope, and Git state, covering text-like or binary-like classification, safe preview type, Monaco suitability, HEX availability, Diff availability, large-file status, and preferred fallback mode. The client SHALL NOT infer extra filesystem authority from a filename extension.

#### Scenario: Capabilities published for a file

- **WHEN** a file panel resolves its capabilities
- **THEN** the server supplies the normalized text/binary classification, safe preview type, Monaco suitability, HEX availability, Diff availability, large-file status, and preferred fallback mode

#### Scenario: Unsupported or unsafe preview

- **WHEN** Preview is unsupported or unsafe for the file
- **THEN** the panel falls back to Text or HEX

### Requirement: Bounded capability snapshot

Before opening content, the server MAY publish a bounded capability snapshot for the canonical file containing normalized type, size, binary classification, Preview/Text/HEX availability, large-file status, and preferred fallback mode. The snapshot SHALL never include file bytes, and prefix inspection SHALL be bounded and cancellation-aware.

#### Scenario: Snapshot excludes bytes

- **WHEN** the server publishes a capability snapshot
- **THEN** the response contains classification and availability fields only and contains no file bytes

#### Scenario: Cancelled prefix inspection

- **WHEN** a capability request is cancelled during bounded prefix inspection
- **THEN** the inspection stops and no result is published

### Requirement: Bounded content surface

The content surface SHALL return only project-relative range records. Text and HEX reads SHALL carry bounded byte offsets and total size; Markdown, image, and PDF previews SHALL be capped asset reads. Concurrent reads SHALL be limited per server, cancellation SHALL be checked before and after storage access, and the response SHALL carry the server-authorized decoded-image pixel cap for the client renderer.

#### Scenario: Ranged text read

- **WHEN** a client reads a text range
- **THEN** the response carries bounded byte offsets and the file's total size

#### Scenario: Concurrent read limit

- **WHEN** concurrent content reads exceed the per-server limit
- **THEN** the excess reads are bounded rather than admitted

#### Scenario: Image pixel cap

- **WHEN** a client receives an image preview source
- **THEN** the response carries the server-authorized decoded-image pixel cap

### Requirement: Resumable ranged transfer

Ranged content transfer SHALL be resumable by acknowledged byte offset. Cancellation SHALL NOT advance that offset, and a retry MAY request the same bounded chunk. When a file watch cursor is too old and the server returns `resyncRequired`, the client SHALL discard stale transfer assumptions and restart from offset zero against a fresh bounded snapshot.

#### Scenario: Cancelled chunk retried

- **WHEN** a ranged transfer is cancelled mid-chunk
- **THEN** the acknowledged offset does not advance
- **AND** a retry may request the same bounded chunk

#### Scenario: Resync required

- **WHEN** the server returns `resyncRequired` for an over-old watch cursor
- **THEN** the client discards stale transfer assumptions and restarts from offset zero against a fresh bounded snapshot

### Requirement: File adapter identity binding

The protocol-facing file adapter SHALL bind file operations to one authenticated server, project, and session identity. `files.open` SHALL canonicalize a project-relative path and reuse the existing session for that canonical project path. `files.metadata`, `files.read-range`, and `files.read-text` SHALL revalidate the canonical path before reading. `files.edit`, `files.save`, `files.reload`, `files.keep-local`, and `files.close` SHALL require write scope plus ordered draft and disk revisions. A mismatched server, project, session, or canonical replacement SHALL be rejected at the adapter boundary.

#### Scenario: Opening reuses the canonical session

- **WHEN** `files.open` is called for a project-relative path
- **THEN** the path is canonicalized and the existing session for that canonical project path is reused

#### Scenario: Mismatched identity

- **WHEN** a call names a different server, project, session, or a canonical replacement
- **THEN** the adapter rejects it

#### Scenario: Write call without ordered revisions

- **WHEN** `files.edit`, `files.save`, `files.reload`, `files.keep-local`, or `files.close` is called without write scope or without ordered draft and disk revisions
- **THEN** the call is rejected

### Requirement: Adapter bounds and authorization claims

Range reads SHALL be bounded by the session limit, edit bytes SHALL be bounded by the draft limit, and JSON range responses SHALL carry bounded base64 bytes rather than exposing host filesystem handles. Read and write session calls SHALL require the authenticated project claim; an administrative host identity MAY explicitly select a project, and a project id supplied only in an untrusted payload SHALL never grant access.

#### Scenario: Oversized range request

- **WHEN** a range read exceeds the session limit
- **THEN** the response is bounded to that limit

#### Scenario: Project id from an untrusted payload

- **WHEN** a request supplies a project id only in its payload without an authenticated project claim
- **THEN** access is not granted

### Requirement: Canonical path resolution fails closed

Canonical file operations SHALL fail closed when a project root disappears. The resolver SHALL re-check the final real path so symlink escapes and case aliases cannot cross the project boundary. Catalog traversal SHALL apply bounded name-based ignore patterns before descending into a directory.

#### Scenario: Project root disappears

- **WHEN** a project root is no longer present at operation time
- **THEN** the file operation fails closed

#### Scenario: Symlink escape attempt

- **WHEN** a path resolves through a symlink or case alias to a real path outside the project
- **THEN** the resolver rejects it at the final path check

### Requirement: Atomic save on disk

Save SHALL declare the expected disk revision and write atomically using a temporary file plus replace. A failed write SHALL leave both the disk bytes and the retained draft unchanged. Save SHALL succeed for every file name the filesystem accepts.

#### Scenario: Successful atomic save

- **WHEN** a save with the expected disk revision succeeds
- **THEN** the target is replaced only after the bounded write succeeds

#### Scenario: Failed write

- **WHEN** the bounded write fails
- **THEN** the disk bytes and the retained draft are unchanged

#### Scenario: Save of a file name the old temporary name could not fit

- **WHEN** a user saves a file whose name is long enough that a temporary name derived from it would exceed the platform's name limit
- **THEN** the save succeeds
- **AND** the target holds the saved content with no temporary file left beside it

### Requirement: Saving keeps the file's mode

A save SHALL leave the file with the permission bits (owner, group and other read, write and execute) it had before the save, whatever the server's umask. The setuid, setgid and sticky bits SHALL NOT be carried onto the saved file. A sparse save SHALL keep the mode in the same way as a full save.

#### Scenario: Saving an executable script

- **WHEN** a user edits and saves a file whose mode is 0755
- **THEN** the file holds the saved content and its mode is still 0755

#### Scenario: Saving a group-writable file

- **WHEN** a user saves a file whose mode is 0664 on a server whose umask is 022
- **THEN** the file's mode is still 0664

#### Scenario: Sparse save of a group-writable file

- **WHEN** a sparse save edits a file whose mode is 0664 on a server whose umask is 022
- **THEN** the file's mode is still 0664

#### Scenario: Saving a file with a setuid bit

- **WHEN** a user saves a file whose mode is 4755
- **THEN** the file's mode is 0755

### Requirement: A save never widens who can read the file

A save SHALL NOT let anyone read or write the file who could not before. While a save of an existing file is being written, its temporary file SHALL be readable and writable by its owner only. When the saved file's group differs from the original's, its group bits SHALL be no wider than the original's other bits.

#### Scenario: Saving a file owned by another group

- **WHEN** a user whose group is `staff` saves a file whose mode is 0640 and whose group is `finance`
- **THEN** the saved file's mode is 0600

#### Scenario: Temporary file while a save is written

- **WHEN** a user saves a file whose mode is 0664
- **THEN** the temporary file written beside it is mode 0600 until it replaces the file

### Requirement: Saving through a symbolic link keeps the link

A save of a file opened through a symbolic link SHALL write the content to the link's canonical target inside the authorized root and SHALL leave the link, and every link in a chain of links, in place. The atomic temporary file SHALL replace the target, never the link. Opening a path whose link is dangling, or whose target lies outside the authorized root, SHALL fail and SHALL leave the link unchanged.

#### Scenario: Save through a symlink into another folder of the project

- **WHEN** a user saves a file opened at a path that is a symbolic link to a file in another folder of the same project
- **THEN** the target file holds the saved content
- **AND** the opened path is still a symbolic link with the same link text, and no temporary file is left beside it

#### Scenario: Dangling symlink

- **WHEN** a user opens a path that is a symbolic link whose target does not exist
- **THEN** the open fails and the link remains a symbolic link

#### Scenario: Symlink out of the project

- **WHEN** a user opens a path that is a symbolic link to a file outside the authorized root
- **THEN** the open fails, the link remains a symbolic link, and the outside file is unchanged

### Requirement: Preview mode content types

Preview SHALL support Markdown, images, PDF, and HTML. A Markdown link or relative asset SHALL resolve relative to the file's folder, or relative to the project root when it begins with `/`, and SHALL remain within the project root. A link in a rendered Markdown preview SHALL NOT replace or navigate the workspace and SHALL NOT address the application's own origin. Credential-free HTTP and HTTPS links SHALL open through the normal external-link policy. A fragment link SHALL stay within the rendered document. Raw HTML and active content in Markdown SHALL be sanitized. Images SHALL use bounded decoded dimensions and fit controls, and PDF pages SHALL render lazily. HTML SHALL render as a web page in a sandboxed webview.

#### Scenario: Relative Markdown asset

- **WHEN** a Markdown preview references a relative asset
- **THEN** it resolves relative to the file's folder and stays within the server-authorized content path

#### Scenario: Project-root-relative Markdown link

- **WHEN** a user activates a link that begins with `/`, such as `[guide](/docs/x.md)`, in a rendered Markdown preview
- **THEN** the linked file resolves against the project root and opens in its default presentation
- **AND** the workspace does not navigate

#### Scenario: Project-root-relative Markdown asset

- **WHEN** a rendered Markdown preview references an asset that begins with `/`, such as `![logo](/img/logo.png)`
- **THEN** the asset loads from the project root, not the application origin

#### Scenario: Relative Markdown link

- **WHEN** a user activates a link relative to the file's folder in a rendered Markdown preview
- **THEN** the linked file resolves against the file's folder and opens in its default presentation
- **AND** the workspace does not navigate

#### Scenario: Markdown reference that leaves the project root

- **WHEN** a user follows a reference that resolves outside the project root, such as `/../outside.md` or a `%2F`-smuggled equivalent, or a reference to the root folder itself
- **THEN** nothing opens, no request is made to the application's own origin, and the workspace stays on the preview

#### Scenario: Markdown link the preview cannot resolve

- **WHEN** a user activates a link that resolves to neither a project file nor an external URL, such as a `mailto:` link or a protocol-relative `//host/x` link
- **THEN** nothing opens and the workspace stays on the preview

#### Scenario: Middle-click on a Markdown link

- **WHEN** a user activates a link with a middle click
- **THEN** it is intercepted like a primary click and does not open a new window at the application origin

#### Scenario: Right-click on a Markdown link

- **WHEN** a user right-clicks a link
- **THEN** no link is opened and the context menu is unaffected

#### Scenario: Fragment on a file link

- **WHEN** a user activates a file link that carries a fragment, such as `/docs/x.md#install`
- **THEN** the file opens and the fragment is not applied

#### Scenario: Grant-tab preview reference

- **WHEN** a preview that opens no neighbouring files (a grant tab, ADR-0160) renders a link or asset that names a project file
- **THEN** the link opens nothing and the asset is not loaded, and nothing is requested from the application's own origin

#### Scenario: Raw HTML in Markdown

- **WHEN** previewed Markdown contains raw HTML or active content
- **THEN** the content is sanitized before rendering

#### Scenario: External link in Markdown

- **WHEN** a user activates a credential-free HTTP or HTTPS link in a preview
- **THEN** it opens through the normal external-link policy
- **AND** the workspace does not navigate

#### Scenario: Fragment link in Markdown

- **WHEN** a user activates a fragment link within the rendered document
- **THEN** the document scrolls to that fragment

#### Scenario: Content too large for full preview

- **WHEN** content is too large or unsafe for a full preview
- **THEN** the panel uses an incremental path or falls back explicitly

#### Scenario: HTML file in Preview

- **WHEN** a user selects Preview on an HTML file
- **THEN** the page renders in a sandboxed webview

### Requirement: Text mode engines

Text mode SHALL provide a Monaco engine for normal files and an explicitly selected rich large-file path, and a Performant engine for ranged, virtualized access. Monaco SHALL provide language detection, syntax highlighting, and standard editing for a complete bounded text model through language tokenizers. No language service SHALL run in the client: the editor SHALL compute no diagnostics, completions, hovers, signature help, or semantic analysis.

#### Scenario: Normal file in Text mode

- **WHEN** a normal-sized file opens in Text mode
- **THEN** Monaco provides language detection, syntax highlighting, and standard editing over a complete bounded text model

#### Scenario: Source file with project-level references

- **WHEN** a source file that references other files, packages, or compiler configuration opens in Text mode
- **THEN** it is tokenized and highlighted
- **AND** the client computes no diagnostics, completions, hovers, signature help, or semantic analysis for it

### Requirement: Performant text engine behaviour

The Performant engine SHALL read text in ranges, render visible lines plus bounded overscan, support selection, cursor movement, editing, scrolling, and line numbers, SHALL NOT create one in-memory string for a multi-gigabyte file, and SHALL read and write through the shared draft model.

For a project-root file, the server SHALL resolve text metadata and line reads against the current project root.

#### Scenario: Multi-gigabyte file

- **WHEN** a multi-gigabyte file is opened in Performant text mode
- **THEN** it is read in ranges with visible lines plus bounded overscan and no single in-memory string for the whole file

#### Scenario: Editing in Performant mode

- **WHEN** a user edits in Performant text mode
- **THEN** the edit reads and writes through the shared draft model

#### Scenario: Opening a file after the project root changes

- **WHEN** the project root changes and a file opens in Performant text mode at a path shared by the previous and current roots
- **THEN** its text metadata and lines come from the current project root

#### Scenario: A path exists under only one root

- **WHEN** the project root changes and a Performant text request names a path that exists under only one of the two roots
- **THEN** a path in the current root opens and a path unique to the previous root is refused as missing

#### Scenario: A project is closed and opened again

- **WHEN** a project closes after a Performant text read
- **THEN** its project-root text requests are refused while the project is closed
- **AND** when the project opens again, its text metadata and lines are resolved from the root it opens with

### Requirement: Encoding handling in ranged text

Incremental decoding SHALL preserve character boundaries between ranges and SHALL report invalid encoding without corrupting the file. Bounded text ranges SHALL return an `invalidEncoding` marker with replacement text for malformed UTF-8. Binary files SHALL remain available through HEX ranges and SHALL NOT be silently coerced into text. Large text SHALL still report its total size while only the requested range is transferred.

#### Scenario: Malformed UTF-8 in a range

- **WHEN** a bounded text range contains malformed UTF-8
- **THEN** the response carries an `invalidEncoding` marker with replacement text and the file is not corrupted

#### Scenario: Character split across ranges

- **WHEN** a multi-byte character spans a range boundary
- **THEN** incremental decoding preserves the character boundary

#### Scenario: Binary file requested as text

- **WHEN** a binary file is read
- **THEN** it remains available through HEX ranges and is not silently coerced into text

### Requirement: HEX mode

HEX mode SHALL be a virtualized byte editor providing offsets, configurable bytes per row, hexadecimal and ASCII columns, selection and byte editing, ranged reads, and the shared draft and dirty state. HEX saves SHALL preserve the draft's exact bytes and enforce the shared save checks. It SHALL render visible rows plus bounded overscan rather than one DOM node per byte, and SHALL be the preferred fallback for binary data that cannot be previewed safely.

#### Scenario: Editing bytes

- **WHEN** a user edits a byte in HEX mode
- **THEN** the change is applied to the shared draft and the panel becomes dirty

#### Scenario: Binary fallback

- **WHEN** binary data cannot be previewed safely
- **THEN** HEX is the preferred fallback mode

#### Scenario: Large binary rendering

- **WHEN** a large binary file is displayed in HEX mode
- **THEN** only visible rows plus bounded overscan are rendered

#### Scenario: Saving edited bytes

- **WHEN** a user changes a byte in HEX mode and saves a draft that fits the connection's file edit limits
- **THEN** the saved file contains the exact edited bytes and preserves every other byte
- **AND** the panel clears dirty state if the draft has not changed during the save

#### Scenario: Saving against a changed disk revision

- **WHEN** the file changes on disk after a user edits it in HEX mode and the user attempts to save against the earlier disk revision
- **THEN** the save reports a conflict, the on-disk change is preserved, and the HEX draft remains available

#### Scenario: Editing a text file with a byte order mark in HEX

- **WHEN** a user opens a UTF-8 text draft with a leading byte order mark in HEX and edits a byte after the mark
- **THEN** the byte's offset includes the byte order mark and saving preserves the mark

### Requirement: Diff mode

Diff mode SHALL be a read-only, lazy, virtualized HTML viewer supporting unified and side-by-side layouts. The default layout SHALL be a server preference shared across clients; changing it SHALL update later Diff panels as well as the current panel where practical.

#### Scenario: Changing the default layout

- **WHEN** a user changes the Diff layout preference
- **THEN** the server preference is updated for later Diff panels and, where practical, the current panel

#### Scenario: Diff is read-only

- **WHEN** a file is displayed in Diff mode
- **THEN** the viewer accepts no edits

### Requirement: Server-generated diff contract

The server SHALL determine repository membership, obtain the selected file's working tree versus `HEAD` diff, and normalize hunks into bounded structured rows. When the selected worktree has a `HEAD` commit, the server SHALL distinguish untracked files from tracked files with an empty diff. The server SHALL interpret the selected file path literally. A failed tracking lookup SHALL be reported as a query error. Clients SHALL NOT receive raw Git command output as the rendering contract.

#### Scenario: File in a repository

- **WHEN** a tracked file is opened in Diff mode
- **THEN** the server returns the working tree versus `HEAD` diff normalized into bounded structured rows

#### Scenario: Diff unavailable states

- **WHEN** Git is missing, the file is outside a repository, the file is untracked, the content is binary, the diff is too large, or a tracked file has no diff
- **THEN** the server reports that distinct state

#### Scenario: An untracked file and an unchanged tracked file

- **WHEN** the selected worktree has an untracked file and a tracked file that matches `HEAD`
- **THEN** the server reports no diff and no hunks for both files
- **AND** only the unchanged tracked file is reported as tracked

#### Scenario: Tracking differs between worktrees

- **WHEN** a file in a linked worktree has no diff and its tracking differs from the same relative path in the main worktree
- **THEN** the server reports the tracking state of the linked worktree's file

#### Scenario: An untracked bracketed file has tracked neighbors

- **WHEN** `[id].ts` is untracked and `i.ts` and `d.ts` are tracked
- **THEN** the server reports that `[id].ts` is untracked and returns no hunks

#### Scenario: The tracking lookup fails

- **WHEN** Git cannot complete the selected file's tracking lookup
- **THEN** the query fails with an error and has no tracking verdict

#### Scenario: A staged addition

- **WHEN** a newly added file is staged in the selected worktree
- **THEN** the server reports the file as tracked and returns its additions against `HEAD`

#### Scenario: Too-large Git diff

- **WHEN** a bounded Git diff exceeds its limit
- **THEN** the server reports its explicit too-large state rather than disabling Diff mode

#### Scenario: An unchanged bracketed file has edited neighbors

- **WHEN** `[id].ts` matches `HEAD` and `i.ts` and `d.ts` have edits
- **THEN** the server reports no changes and returns no hunks for `[id].ts`

#### Scenario: A bracketed file and its neighbors are edited

- **WHEN** `[id].ts`, `i.ts` and `d.ts` all have edits
- **THEN** the server returns only the hunks for `[id].ts`

### Requirement: Large-file engine choice

Files larger than 100 MB SHALL be treated as large. When a Monaco-backed path is relevant, Terminay SHALL ask on each open whether to use Performant or Monaco. The choice SHALL be scoped to that open panel and SHALL NOT be remembered globally. Performant SHALL use ranged reads and virtualization, Monaco SHALL load a complete bounded model after the user chooses it, and a user SHALL be able to switch from Performant to Monaco from inside the panel.

#### Scenario: Opening a large file

- **WHEN** a user opens a file larger than 100 MB where a Monaco-backed path is relevant
- **THEN** Terminay asks whether to use Performant or Monaco

#### Scenario: Choice is not remembered

- **WHEN** the user opens the same large file again
- **THEN** Terminay asks again rather than reusing a remembered engine choice

#### Scenario: Switching to Monaco

- **WHEN** a user in Performant mode chooses Monaco from inside the panel
- **THEN** Monaco loads a complete bounded model for that panel

### Requirement: Shared file viewer client facade

The Performant viewer SHALL request bounded `file.text-metadata` and `file.text-lines` queries through the shared `FileViewerClient` over the selected server's application transport. Ranged text probes and sparse saves, including revision preconditions, SHALL use the same facade. Components SHALL NOT access preload APIs directly and Desktop SHALL NOT translate file operations.

#### Scenario: Performant viewer requests text

- **WHEN** the Performant viewer needs metadata or lines
- **THEN** it issues bounded `file.text-metadata` and `file.text-lines` queries through the shared client over the selected server's application transport

#### Scenario: Desktop host does not translate

- **WHEN** a desktop client performs a file operation
- **THEN** the operation travels the same server contract and Desktop does not translate it into a host preload call

### Requirement: Server file surface registration

Every server composition, standalone and embedded Desktop alike, SHALL register
the file-session surface, the Git diff projection (`file.get-git-diff`), the
mutation-revision query (`file.mutation-revision`), and the bounded sparse save
command (`file.save-sparse`) from one shared implementation before a connected
panel is usable. Each request SHALL name its project, and SHALL resolve its path
against the canonical root of that project or the server-resolved root of the
named folder.

#### Scenario: Panel becomes usable

- **WHEN** a connected file panel is presented against an embedded Desktop server or a standalone server
- **THEN** the file-session surface, diff projection, mutation-revision query, and bounded sparse save command are already registered

#### Scenario: Standalone server diffs a modified tracked file

- **WHEN** a client asks a standalone server for the Git diff of a tracked file modified since `HEAD`
- **THEN** the server reports the file as tracked and returns its working tree versus `HEAD` hunks

#### Scenario: Standalone server saves a sparse draft

- **WHEN** a client reads a file's mutation revision from a standalone server and sends a sparse save with that revision
- **THEN** the server applies the edits to the file

#### Scenario: Stale sparse save

- **WHEN** a sparse save names a revision the file no longer has
- **THEN** the server refuses it and leaves the file unchanged

#### Scenario: Target outside the named project

- **WHEN** a diff, mutation-revision or sparse-save request names a path outside the named project's or folder's root, or a sparse save names a root other than that project's or folder's
- **THEN** the server refuses the request

#### Scenario: Sparse save without a project

- **WHEN** a sparse save arrives without a project id
- **THEN** the server refuses it instead of searching open projects for a matching root

#### Scenario: Folder-scoped request

- **WHEN** a request names a folder of the project
- **THEN** the server resolves that folder's root for the request and diffs or saves the file in it

#### Scenario: Linked folder diff for a subfolder project

- **WHEN** a client requests a diff for a modified tracked file in a linked worktree folder and the project opens a subfolder of the repository
- **THEN** the server reports the file as tracked and returns its hunks against the linked worktree's HEAD

### Requirement: Per-mode resource limits

All modes SHALL apply independent limits for range size, concurrent reads, decoded image dimensions, Markdown work, diff work, and client memory. Cancellation and backpressure SHALL follow the application protocol.

#### Scenario: Limit reached in a mode

- **WHEN** any of range size, concurrent reads, decoded image dimensions, Markdown work, diff work, or client memory reaches its limit
- **THEN** the mode applies that limit independently and follows protocol cancellation and backpressure

### Requirement: Shared draft session

One server-owned file session SHALL coordinate the on-disk base revision and draft edits for the panel. Text and HEX SHALL mutate that same draft. A clean file SHALL match its confirmed disk revision and a dirty file SHALL differ from it. Dirty panels SHALL show an accessible dirty indicator.

#### Scenario: Editing in Text then HEX

- **WHEN** a user edits in Text mode and then switches to HEX mode
- **THEN** both modes mutate the same server-owned draft

#### Scenario: Dirty indication

- **WHEN** a draft differs from the confirmed disk revision
- **THEN** the panel shows an accessible dirty indicator

### Requirement: Bounded session metadata response

The server-owned session metadata response SHALL contain only the canonical path, bounded disk metadata (size and optional host identity, mtime, and mode), ordered disk and draft revisions, and dirty, conflict, and watch state. It SHALL never return file bytes or an uncanonicalized client path, and unknown host metadata SHALL be omitted rather than invented.

#### Scenario: Metadata requested

- **WHEN** a client requests file session metadata
- **THEN** the response carries the canonical path, bounded disk metadata, ordered revisions, and dirty/conflict/watch state, and no file bytes

#### Scenario: Unknown host metadata

- **WHEN** host identity, mtime, or mode is unknown
- **THEN** the field is omitted rather than invented

### Requirement: Save dispatch and semantics

Save SHALL be available through the keyboard command. The active file panel SHALL register its current save handler with its project workspace, and menu or keyboard save dispatch SHALL resolve that registry by active panel identity rather than depending on a mutable Dockview parameter snapshot. A successful save SHALL advance the base revision to the saved content and SHALL clear dirty state only when the draft still equals that content; a failed or conflicting save SHALL preserve the draft. File lists workspace creation and management surfaces and SHALL NOT duplicate Save.

#### Scenario: Keyboard save

- **WHEN** a user issues the save keyboard command with a file panel active
- **THEN** dispatch resolves the active panel's registered save handler by panel identity

#### Scenario: Successful save

- **WHEN** a save succeeds and the draft has not changed since the save began
- **THEN** the base revision advances and dirty state is cleared

#### Scenario: Failed or conflicting save

- **WHEN** a save fails or conflicts
- **THEN** the draft is preserved

### Requirement: Authoritative draft revisions

Clients MAY use optimistic local editing, but the server SHALL remain authoritative for the ordered draft revision. A stale client edit SHALL receive a conflict or resync response rather than overwriting newer edits. This contract coordinates Terminay clients and is not simultaneous collaborative text editing.

#### Scenario: Stale client edit

- **WHEN** a client submits an edit against a draft revision older than the server's
- **THEN** the server returns a conflict or resync response and does not overwrite newer edits

### Requirement: File watches

Open clean files SHALL be watched on the server. An external change to a clean file SHALL advance the disk revision and refresh connected clients. An external change to a dirty file SHALL stop auto-refresh and create a conflict.

#### Scenario: External change to a clean file

- **WHEN** an open clean file changes on disk
- **THEN** the disk revision advances and connected clients refresh

#### Scenario: External change to a dirty file

- **WHEN** an open dirty file changes on disk
- **THEN** auto-refresh stops and a conflict is created

### Requirement: Conflict resolution actions

The conflict banner SHALL offer **Reload from disk** and **Keep local edits**. Reload SHALL discard the draft only after explicit confirmation. Keep local edits SHALL rebase or retain the draft against the new disk revision and SHALL require an explicit later save.

#### Scenario: Reload from disk

- **WHEN** a user chooses Reload from disk on a conflict
- **THEN** the draft is discarded only after explicit confirmation

#### Scenario: Keep local edits

- **WHEN** a user chooses Keep local edits
- **THEN** the draft is rebased or retained against the new disk revision and an explicit later save is required

### Requirement: Recoverable filesystem states

Rename, delete, atomic replace, temporarily unavailable roots, and watch overflow SHALL produce distinct recoverable states.

#### Scenario: File renamed or deleted externally

- **WHEN** an open file is renamed, deleted, atomically replaced, its root becomes temporarily unavailable, or its watch overflows
- **THEN** the panel presents the corresponding distinct recoverable state

### Requirement: Initial load failure surface

A failed initial metadata request SHALL replace the loading state with an accessible error and retry action and SHALL NOT leave an indefinite spinner. A failed initial read of the whole content a panel loads for its Text, HEX, or Document view SHALL present the same accessible error and retry action, in editable and read-only panels alike, and SHALL NOT present the file as empty. Such a read that fails after the panel's content has loaded SHALL keep the panel and its draft.

#### Scenario: Metadata request fails

- **WHEN** the initial metadata request for a file panel fails
- **THEN** the loading state is replaced with an accessible error and a retry action

#### Scenario: Content read fails in an editable panel

- **WHEN** the initial content read for an editable file panel fails
- **THEN** the panel shows an accessible error with a retry action instead of an empty file
- **AND** retrying after the file becomes readable shows its content

### Requirement: Bounded watch history

Watch cursors SHALL replay only bounded history. A reconnect whose cursor is older than retained history SHALL receive `resyncRequired` and SHALL fetch a fresh bounded file snapshot rather than receiving an unbounded event backlog.

#### Scenario: Reconnect with an over-old cursor

- **WHEN** a client reconnects with a watch cursor older than retained history
- **THEN** the server returns `resyncRequired` and the client fetches a fresh bounded snapshot

### Requirement: Unsaved edits survive a reconnect
When a file panel holds unsaved edits and the connection or folder context it reads through is replaced, the panel SHALL keep the edits and SHALL NOT replace them with the file's content on disk. If the file on disk no longer matches what the edits were made against, the panel SHALL offer **Reload from disk** and **Keep local edits**. When the workspace is mounted again in the same window, a file tab that held unsaved edits SHALL be shown again with them, under the same rule. Edits the user saved, reloaded over or discarded SHALL NOT return.

#### Scenario: Reconnect with the file unchanged
- **WHEN** a file has unsaved Text edits and the connection is replaced
- **THEN** the editor keeps the typed text, the tab stays marked unsaved, and no conflict is shown

#### Scenario: Reconnect with the file changed on disk
- **WHEN** a file has unsaved edits, changes on disk while disconnected, and the connection is replaced
- **THEN** the editor keeps the typed text and offers Reload from disk or Keep local edits

#### Scenario: Workspace mounted again
- **WHEN** the workspace remounts while a file tab has unsaved edits
- **THEN** the tab is opened again with those edits

#### Scenario: Discarded edits
- **WHEN** a user closes a tab with unsaved edits, answers Discard and opens the file again
- **THEN** the file's content on disk is shown

#### Scenario: Saving after a reconnect
- **WHEN** a file has unsaved edits, changes on disk while disconnected, and the user tries to save after the connection is replaced
- **THEN** the file is not overwritten unless the user has chosen Keep local edits

### Requirement: Unsaved edits are confirmed before close

Closing a file panel that holds edits which are not saved and are not autosaved SHALL first ask whether to save them, discard them or cancel. The question SHALL name the file, start on Cancel, and be asked however the user closes the panel: its tab, the close command, the compact switcher, an agent's close, or the deletion of its folder. A save that fails SHALL bring the panel in front. The panel SHALL close only after a save that leaves nothing unsaved, or after Discard. Cancel, and a save that fails or is followed by newer edits, SHALL keep the panel open with its draft. A panel with nothing unsaved SHALL close without this question.

#### Scenario: Cancel
- **WHEN** a user closes a tab with unsaved Text edits and answers Cancel
- **THEN** the tab stays open with the edits and the file on disk is unchanged

#### Scenario: Save
- **WHEN** a user closes a tab with unsaved edits and answers Save
- **THEN** the file holds the edits and the tab closes

#### Scenario: Discard
- **WHEN** a user closes a tab with unsaved edits and answers Discard
- **THEN** the tab closes and the file on disk is unchanged

#### Scenario: Save fails
- **WHEN** the file changed on disk and the user answers Save
- **THEN** the tab stays open with the edits and offers the conflict choice

#### Scenario: Nothing unsaved
- **WHEN** a user closes a tab with nothing unsaved
- **THEN** it closes without a question

#### Scenario: Large file edits
- **WHEN** a tab holds unsaved ranged edits to a large file and is closed
- **THEN** the same question is asked

### Requirement: Panel close releases resources

Closing the final panel for a file SHALL release its watch and bounded draft resources after normal close and dirty confirmation.

#### Scenario: Closing the last panel for a dirty file

- **WHEN** a user closes the final panel for a file
- **THEN** normal close and dirty confirmation runs and the watch and bounded draft resources are then released

### Requirement: Multi-client file coordination

Every command SHALL name the exact server, project, panel or file session, and expected revision. Connected clients SHALL receive ordered disk, draft, save, and conflict events. A client SHALL reconnect from known revisions or request a fresh bounded snapshot. Client disconnect SHALL NOT discard a server-held dirty draft. Another client SHALL NOT save, reload, or close a dirty file without the same authorization and explicit conflict rules.

#### Scenario: Ordered events to connected clients

- **WHEN** a disk, draft, save, or conflict change occurs
- **THEN** every connected client receives the ordered event

#### Scenario: Client disconnects with a dirty draft

- **WHEN** a client holding a dirty file disconnects
- **THEN** the server-held dirty draft is preserved

#### Scenario: Second client acts on a dirty file

- **WHEN** another client attempts to save, reload, or close a dirty file
- **THEN** it must satisfy the same authorization and explicit conflict rules

### Requirement: File security boundaries

Filesystem operations SHALL use canonical server-side path validation at the final operation boundary. Symlinks, worktrees, case rules, deleted roots, and replacements SHALL be revalidated rather than trusted from an earlier client response. Preview rendering SHALL be sandboxed. Markdown, image, PDF, and text previews SHALL NOT execute file-provided script. An HTML preview SHALL execute file-provided script only inside an opaque-origin frame that has no Terminay authority and no network access. File contents and paths SHALL never pass through the hosted signaling service. Protocol responses SHALL be bounded and SHALL reveal no data outside the authorized project scope, except the content and metadata of a file named by a terminal-path read grant held by the requesting connection. Save, reload, delete-related, and conflict actions SHALL reject stale or cross-server identities.

#### Scenario: Revalidation at the operation boundary

- **WHEN** a client submits a path validated by an earlier response
- **THEN** the server revalidates symlinks, worktrees, case rules, deleted roots, and replacements at the final operation boundary

#### Scenario: Script in previewed content

- **WHEN** a Markdown, image, PDF, or text preview contains script
- **THEN** the sandboxed preview does not execute it

#### Scenario: Script in an HTML preview

- **WHEN** an HTML preview contains script
- **THEN** the script runs only inside the opaque-origin frame
- **AND** it has no Terminay authority and no network access

#### Scenario: Remote client file transfer

- **WHEN** a remote client reads or writes file content
- **THEN** the contents and paths do not pass through the hosted signaling service

#### Scenario: Stale or cross-server action

- **WHEN** a save, reload, delete-related, or conflict action names a stale or cross-server identity
- **THEN** it is rejected

### Requirement: File viewer non-goals

The file viewer SHALL NOT run a language service in the client, nor provide an IDE contract beyond the editor's built-in highlighting and editing features together with the language features the server provides, editing in Preview or Diff, simultaneous collaborative editing, a remembered large-file engine choice, or a redesigned full file tree.

#### Scenario: Language server requested

- **WHEN** diagnostics, completions, hovers, or definitions are expected from the file viewer
- **THEN** they come from the server's language intelligence capability when a contributed language server serves the file, and are absent otherwise
- **AND** the client runs no language service of its own

#### Scenario: Two users editing one file

- **WHEN** two clients edit the same file at once
- **THEN** they are coordinated by ordered draft revisions and conflicts, not by simultaneous collaborative editing

### Requirement: TypeScript and JavaScript React files highlight as their base language

Text mode SHALL highlight `.tsx` files with the TypeScript grammar and `.jsx` files with the JavaScript grammar, because those grammars cover JSX syntax.

#### Scenario: TypeScript React file

- **WHEN** a `.tsx` file opens in Text mode
- **THEN** it is highlighted with the TypeScript grammar, including its JSX syntax

#### Scenario: JavaScript React file

- **WHEN** a `.jsx` file opens in Text mode
- **THEN** it is highlighted with the JavaScript grammar, including its JSX syntax

### Requirement: The workspace bundle carries no client language workers

The server-served workspace UI bundle SHALL contain no TypeScript, CSS, HTML, or JSON language worker and no language mode that starts one. Only the editor's base worker SHALL be emitted. A build check SHALL fail when any such language worker or language mode is emitted into the bundle.

#### Scenario: Language worker emitted into the bundle

- **WHEN** a build emits a TypeScript, CSS, HTML, or JSON language worker or language mode into the workspace UI bundle
- **THEN** the build check fails

### Requirement: Text mode consumes server language features

Text mode SHALL present the server's language intelligence for the open file. `language.diagnostics` events SHALL be applied as editor markers keyed by the document revision they were computed against. Completion, hover, and definition SHALL be provided through the editor's provider hooks, which SHALL call a language gateway that is the only client code naming the language operations. Every request SHALL carry the current draft revision, and a result for a stale revision SHALL be dropped rather than applied. When no provider serves the file, or the language session is unavailable, Text mode SHALL fall back to highlighting and editing with no error surfaced. Choosing a definition result SHALL open the target file through the ordinary file-viewer open path.

#### Scenario: Diagnostics arrive

- **WHEN** a `language.diagnostics` event arrives for the open file at the current draft revision
- **THEN** its diagnostics are applied as editor markers

#### Scenario: Stale result

- **WHEN** a completion, hover, definition, or diagnostics result names a revision older than the current draft revision
- **THEN** the result is dropped and the editor is left unchanged

#### Scenario: Go to definition

- **WHEN** the user follows a definition result that names another project file
- **THEN** that file opens through the ordinary file-viewer open path

### Requirement: Switching a Markdown file panel into Documentation

The File Viewer toolbar SHALL offer an accessible **Open as document** action for Markdown and MDX files, and for no other file. The action SHALL switch the same canonical panel to the Documentation presentation. The panel SHALL keep its server-owned file session, draft, and dirty state.

#### Scenario: Switching to the document view

- **WHEN** a user activates Open as document on a Markdown file panel in the File Viewer presentation
- **THEN** the same panel shows the Documentation presentation with its existing draft

#### Scenario: Not offered for other files

- **WHEN** a File Viewer panel shows a file that is neither Markdown nor MDX
- **THEN** the toolbar offers no Open as document action

### Requirement: Default view by file type

A file panel SHALL open in the view that suits the file's server-published classification, unless the open request names a view or a custom extension default applies. Text, including text recognised only by its content, SHALL open in Text. Markdown, images, and PDFs with a safe preview SHALL open in Preview. Binary data with no safe preview SHALL open in HEX. A custom extension default that names a view the file cannot show SHALL give way to the file's default view.

#### Scenario: Source file

- **WHEN** a user opens a TypeScript file
- **THEN** Text is the selected view

#### Scenario: Text with no recognised extension

- **WHEN** a user opens a file named `Dockerfile` whose content is valid text
- **THEN** Text is the selected view

#### Scenario: Image

- **WHEN** a user opens a PNG image
- **THEN** Preview is the selected view

#### Scenario: Unrecognised binary data

- **WHEN** a user opens a file whose content is binary and has no safe preview
- **THEN** HEX is the selected view

### Requirement: View switcher follows file type

The view switcher SHALL list as tabs only the views that can show the file, ordered with the default view's family first: Text, Preview, Diff for text; Preview, Tasks, Text, Diff for Markdown; Preview, HEX for a previewable image or PDF; HEX for other binary data. A view that can show the file but is not listed as a tab SHALL be reachable from a More views menu beside the tabs; HEX is such a view for every text file. A view chosen from that menu SHALL appear as a tab for as long as it is selected. Diff SHALL remain listed for a text file with nothing to compare, disabled, with the reason available from the tab. Views that cannot show the file SHALL NOT be listed.

#### Scenario: Text file tabs

- **WHEN** a source file with a safe preview is open
- **THEN** the switcher lists Text, Preview, and Diff
- **AND** HEX is offered from the More views menu

#### Scenario: Choosing HEX for a text file

- **WHEN** a user chooses HEX from the More views menu
- **THEN** HEX is shown and appears as the selected tab
- **AND** returning to Text removes the HEX tab

#### Scenario: Image tabs

- **WHEN** a PNG image is open
- **THEN** the switcher lists Preview and HEX only

#### Scenario: Nothing to compare

- **WHEN** a text file that Git does not track is open
- **THEN** Diff is listed, cannot be selected, and gives its reason

### Requirement: File panel chrome

A file panel SHALL carry no status bar of its own and SHALL NOT display the name of its text engine. Unsaved state SHALL be shown on the panel's tab. Text and Preview SHALL present the same file on the same surface colour with the same syntax palette and the same type size and line height.

#### Scenario: No in-panel status bar

- **WHEN** a file panel is open
- **THEN** the panel shows its view switcher and its content and no path, size, engine, or sync strip beneath them

#### Scenario: Switching between Preview and Text

- **WHEN** a user switches a source file between Preview and Text
- **THEN** the background, token colours, and text size are the same in both

### Requirement: HTML preview kind

The server SHALL classify files with the extensions `.html`, `.htm`, and `.xhtml` as text with the preview kind `html`, and SHALL publish that kind only when the file is within the preview size limit. The file viewer SHALL offer both Text and Preview for such a file. A client SHALL NOT treat a file as an HTML preview on the strength of its extension when the server has published a different classification.

#### Scenario: HTML file classification

- **WHEN** the server classifies a file named `index.html`, `page.htm`, or `doc.xhtml` whose content is valid text within the preview size limit
- **THEN** it publishes the preview kind `html`, reports the file as text, and reports Preview as safe

#### Scenario: Tabs offered for an HTML file

- **WHEN** a user opens an HTML file
- **THEN** the view switcher offers both Text and Preview

#### Scenario: HTML file over the preview limit

- **WHEN** an HTML file exceeds the preview size limit
- **THEN** the server does not publish the preview kind `html`
- **AND** the file opens in Text

### Requirement: HTML files open in Preview

A file whose server-published preview kind is `html` SHALL open in Preview, unless the open request names a view or a custom extension default applies.

#### Scenario: Opening an HTML file from the sidebar

- **WHEN** a user opens `index.html` from the file explorer
- **THEN** Preview is the selected view
- **AND** Text is available in the view switcher

#### Scenario: Open request names a view

- **WHEN** an open request for an HTML file names Text
- **THEN** Text is the selected view

### Requirement: HTML preview renders in a sandboxed webview

Preview SHALL render a file of preview kind `html` as a web page inside a frame with an opaque origin, nested in the Terminay sandbox proxy document. The frame SHALL be the same on Terminay Desktop and in a remote browser client. The page, including its script, SHALL have no preload, no host IPC, no application protocol access, no Terminay storage, and no access to the workspace document. A page SHALL NOT replace the document in its frame by navigating; a frame that loads a second document SHALL be removed. A host on which the proxy cannot be framed SHALL report the HTML Preview unavailable with the reason and SHALL NOT render the page by any other means.

#### Scenario: Page renders

- **WHEN** a user selects Preview on an HTML file
- **THEN** the page is rendered as a web page rather than as source text

#### Scenario: Page script runs without authority

- **WHEN** the previewed page contains script
- **THEN** the script runs inside the opaque-origin frame
- **AND** it cannot reach the workspace document, the preload API, the application protocol, or Terminay storage

#### Scenario: Remote browser client

- **WHEN** a remote browser client selects Preview on an HTML file
- **THEN** the page renders in the same sandboxed frame as on Terminay Desktop

#### Scenario: Page navigates itself

- **WHEN** the previewed page navigates its own frame to another document
- **THEN** the frame is removed and the foreign document is not shown as the preview

#### Scenario: Proxy cannot be framed

- **WHEN** the host cannot frame the sandbox proxy
- **THEN** Preview is reported unavailable for the HTML file with the reason
- **AND** the file opens in Text

#### Scenario: Returning to an open HTML preview

- **WHEN** a user switches from an HTML preview to another tab in the same worktree or a tab in another worktree and returns to the open file tab
- **THEN** Preview remains selected and the HTML page renders in its sandbox without requiring the user to toggle modes

### Requirement: HTML preview resources stay within the project

An HTML preview SHALL load a resource the page references by relative path — a stylesheet, script, image, font, or media file named in its markup, or a resource named by a `url()` or `@import` in such a stylesheet — when that path resolves, relative to the file's folder, to a file within the server-authorized project scope. Each resource SHALL be obtained through bounded server file reads, and the number and total size of resources for one preview SHALL be bounded. A reference that resolves outside the authorized scope, that exceeds a bound, or that cannot be read SHALL NOT load, and the rest of the page SHALL still render. The page SHALL have no network access: its content security policy SHALL allow no external origin, so a resource addressed to an external origin SHALL NOT load, a fetch, XMLHttpRequest, WebSocket, EventSource, or beacon from page script SHALL be refused, a form SHALL NOT submit, and the policy SHALL ask for WebRTC to be blocked.

#### Scenario: Relative stylesheet and image

- **WHEN** a previewed page references `./style.css` and `img/logo.png` beside it in the project
- **THEN** the stylesheet is applied and the image is shown

#### Scenario: Resource named inside a stylesheet

- **WHEN** a stylesheet loaded by the previewed page names a project font or image with `url()`
- **THEN** that resource loads

#### Scenario: Reference outside the project scope

- **WHEN** a previewed page references `../../outside/secret.css` resolving outside the server-authorized project scope
- **THEN** the resource does not load
- **AND** the rest of the page renders

#### Scenario: External resource

- **WHEN** a previewed page references a script, stylesheet, or image on an external HTTP or HTTPS origin
- **THEN** the resource does not load

#### Scenario: Script attempts a network request

- **WHEN** script in the previewed page attempts a network request
- **THEN** the request is refused

#### Scenario: Resource bounds exceeded

- **WHEN** a previewed page references more resources, or more resource bytes, than the preview bound allows
- **THEN** resources beyond the bound do not load
- **AND** the panel states that some resources were not loaded

### Requirement: HTML preview follows the draft

An HTML preview SHALL render the file's current draft. When the draft changes, the preview SHALL re-render after a short debounce, without a save. A watched change to a referenced project resource is not required to re-render the preview.

#### Scenario: Unsaved edit

- **WHEN** a user edits an HTML file in Text and switches to Preview without saving
- **THEN** Preview renders the edited content

#### Scenario: Edit while Preview is visible

- **WHEN** the draft of an HTML file changes while its Preview is visible
- **THEN** the preview re-renders with the new content after a short debounce

### Requirement: External links in an HTML preview

A link in an HTML preview that the user activates SHALL open through the normal external-link policy when it is a credential-free HTTP or HTTPS link, and SHALL be honoured only on a user gesture recorded in the page. A link to another project file SHALL NOT replace the previewed document.

#### Scenario: User activates an external link

- **WHEN** a user clicks a credential-free HTTPS link in an HTML preview
- **THEN** it opens through the normal external-link policy

#### Scenario: Script opens a link without a gesture

- **WHEN** script in the previewed page requests that a link be opened and there has been no user gesture in the page
- **THEN** the request is refused

### Requirement: The file viewer's notices and states are shared parts
A conflict, a failure to load, a failed preview and a file whose authority is unavailable SHALL be shown as the shared banner, with their actions as buttons. Loading SHALL be the shared placeholder. A file with nothing to show in a view SHALL say so with the shared empty state. The choice of how to open a large file SHALL be a named card.

#### Scenario: A conflict
- **WHEN** a file changes on disk while it has unsaved edits
- **THEN** a banner above the views says so and offers Reload from disk and Keep local edits

#### Scenario: A file that cannot be read
- **WHEN** a file fails to load
- **THEN** a banner says what happened and offers Retry

### Requirement: View options are shared menus and filters
More views, the hex columns, the diff layout and the tasks layout, sort and grouping SHALL be shared menus that say their current value. The tasks search SHALL be the shared search and its All, Remaining and Done filter the shared filter strip. The editors, the diff and the hex view themselves SHALL be unchanged.

#### Scenario: Changing the hex columns
- **WHEN** a user opens the Columns menu in the hex view and picks 32
- **THEN** the view shows 32 bytes a row and the menu reads Columns: 32

### Requirement: Markdown preview folder paths are URL data

When a Markdown preview resolves a relative link or asset against the file's folder, the folder path SHALL be encoded as URL data. No character in a folder name SHALL add markup or attributes to the preview or change which file a link or asset resolves to.

#### Scenario: Folder name with HTML characters

- **WHEN** a Markdown file in a folder whose name contains quotes, `<`, `>` or `&` links a relative image or file
- **THEN** the preview contains only the image or link element Markdown produced, with no attribute or element taken from the folder name
- **AND** the image or link resolves to the file inside that folder

#### Scenario: Folder name with URL characters

- **WHEN** a Markdown file in a folder whose name contains `#`, `?`, `%` or a space links a relative file
- **THEN** following the link opens the file inside that folder

#### Scenario: Windows drive folder

- **WHEN** a Markdown file in a folder such as `C:\Users\me\project`, or at a drive root such as `C:\`, links a relative image or file
- **THEN** the image or link resolves to the file inside that folder

#### Scenario: Windows network share folder

- **WHEN** a Markdown file in a folder such as `\\server\share\dir` links a relative image or file
- **THEN** the image or link resolves to the file inside that folder on that share

#### Scenario: Folder name that is not well-formed Unicode

- **WHEN** a Markdown file is in a folder whose name contains an unpaired UTF-16 surrogate
- **THEN** the preview still renders, with no attribute or element taken from the folder name

#### Scenario: Backslash in a folder name

- **WHEN** a Markdown file on a POSIX path, in a folder whose name contains `\`, links a relative file
- **THEN** following the link opens the file inside that folder, with the `\` kept as part of the folder name

#### Scenario: Relative link already encoded in Markdown

- **WHEN** a Markdown file links a relative path that is already percent-encoded, such as `my%20notes.md`
- **THEN** the link opens `my notes.md` in the file's folder

#### Scenario: Relative link with an ampersand

- **WHEN** a Markdown file links a relative path containing `&`, such as `a&b.md`
- **THEN** the link opens `a&b.md` in the file's folder

### Requirement: Diff refreshes keep their newest response

When refreshes of one panel's diff overlap, the Diff panel SHALL show the
result of the most recently started refresh, regardless of the order the
responses arrive in. A refresh that a newer refresh has superseded SHALL NOT
change the panel's diff, its status, or its repository information, and its
result SHALL NOT be shown to the person. This holds whether the superseded
refresh succeeds or fails. Starting a refresh supersedes every earlier refresh
in that panel, including one for another path.

#### Scenario: An older response arrives after a newer one

- **WHEN** two refreshes of one panel's diff overlap and the older refresh's response arrives after the newer refresh's response
- **THEN** the panel keeps the newer refresh's diff and does not show the older diff

#### Scenario: An older response arrives while the newer refresh is still in flight

- **WHEN** two refreshes of one panel's diff overlap and the older refresh's response arrives before the newer refresh has answered
- **THEN** the panel does not show the older diff; it shows the newer refresh's result once that refresh answers

#### Scenario: A superseded failure arrives after a newer success

- **WHEN** two refreshes of one panel's diff overlap, the newer refresh succeeds, and the older refresh then fails
- **THEN** the panel keeps the newer refresh's diff and does not show the older refresh's error

#### Scenario: A newer failure replaces an older success

- **WHEN** two refreshes of one panel's diff overlap, an older refresh succeeds, and the newer refresh then fails
- **THEN** the panel shows the newer refresh's failure

#### Scenario: A single refresh

- **WHEN** one refresh of a panel's diff runs with no other refresh in flight
- **THEN** the panel shows that refresh's diff and its status

### Requirement: File Git operations honour the connection's authorization

The diff projection and mutation-revision query SHALL require read scope, and
the sparse save SHALL require write scope. A connection whose claims name a
project SHALL reach only that project; a connection without a project claim
SHALL reach a project only with admin scope. A terminal path grant SHALL NOT
reach any of the three.

#### Scenario: Read-only connection saves

- **WHEN** a connection with read scope sends a sparse save
- **THEN** the server refuses it

#### Scenario: Another project's claim

- **WHEN** a connection whose claims name one project asks for the diff of a file in another
- **THEN** the server refuses it

### Requirement: Failed diff queries are reported as errors

When the panel's Git query fails, the file panel SHALL keep the Diff view
selectable and SHALL show the query's error in the Diff view with a Try again
action. It SHALL NOT describe the file as untracked because a query failed.
Selecting Diff, Try again, or a later change to the file SHALL query Git again.

#### Scenario: Git query fails

- **WHEN** the Git diff or repository query for an open file fails
- **THEN** Diff stays selectable
- **AND** the Diff view shows the query's error with Try again rather than saying the file is not tracked by Git

#### Scenario: Recovering after a failed query

- **WHEN** the Git query for an open file failed and the file then changes, or the user selects Diff or Try again
- **THEN** the panel queries Git again and sets Diff availability from the new answer

#### Scenario: Recovery finds an untracked file

- **WHEN** a query after a failure answers that the file is not tracked, or that Git is unavailable
- **THEN** Diff is no longer selectable and the panel gives that reason

### Requirement: A draft edit carries its text in the command body

A client SHALL send a file session draft edit with the draft bytes in the
command frame body and only the session identity and expected draft revision
in the JSON payload, so that the frame header limit never bounds the size of a
file a user can edit and save. The server SHALL take the draft from the body
as raw bytes. A draft whose frame fits the connection's body and frame limits
SHALL reach the server whatever its size relative to the header limit.

#### Scenario: Saving a text file larger than the header limit

- **WHEN** a user edits a 70 KB text file and saves it
- **THEN** the edit is sent with the draft in the command body, the server
  applies it, and the save writes the edited text to disk

#### Scenario: Multi-byte text across the header limit

- **WHEN** a draft of more than 64 KB contains multi-byte UTF-8 characters
- **THEN** the bytes written on save equal the draft's UTF-8 encoding

#### Scenario: Clearing a file

- **WHEN** a user deletes all of a file's text and saves
- **THEN** the edit is sent with an empty body and no payload text, and the
  server applies an empty draft

### Requirement: A draft edit names its text once

The server SHALL reject a `files.edit` command that carries `text` in its
payload and a non-empty body, without changing the draft.

#### Scenario: Text in both payload and body

- **WHEN** a `files.edit` command carries `text` in its payload and a
  non-empty body
- **THEN** the server rejects it with a `validation` error and the draft is
  unchanged

#### Scenario: A stale large edit

- **WHEN** a body-carried edit names a draft revision older than the server's
- **THEN** the server returns a conflict and does not overwrite the newer draft

### Requirement: Edits made while a save is in flight are kept

Completing a whole-file save SHALL NOT replace the editor's content. Text entered while the save is in flight SHALL remain in the editor and in the draft, and the panel SHALL stay dirty while the draft differs from what was saved. A content read that began before the draft changed SHALL NOT replace the draft; the panel SHALL instead treat the file as changed externally while dirty. A watch event for the panel's own write SHALL NOT be treated as an external change, even while the panel is dirty.

#### Scenario: Typing while a save is in flight

- **WHEN** a user saves and types more before the save completes
- **THEN** the file holds the text as it was when the save began, the editor keeps the newer text, and the panel stays dirty

#### Scenario: Typing back to the saved text

- **WHEN** the user then edits the draft back to exactly the text that was saved
- **THEN** the panel becomes clean without another save

#### Scenario: A read that is overtaken by typing

- **WHEN** the panel reads the file's content and the user types before the read completes
- **THEN** the read is discarded, the typed text stays in the editor, and the panel offers the external-change choice between reloading from disk and keeping local edits

#### Scenario: The panel's own write is observed

- **WHEN** a watch event for the panel's own save arrives while the panel is dirty with newer text
- **THEN** no external-change conflict is raised

#### Scenario: Saving the newer text

- **WHEN** the user then saves again
- **THEN** the newer text is written and the panel becomes clean

### Requirement: Save checks the disk it replaces

A full save SHALL carry the disk state its draft is based on. Before writing, the server SHALL read the file's current disk state. When that state differs from the declared base, or from the session's recorded disk state when no base is declared, the save SHALL write nothing, SHALL keep the draft, SHALL mark the session conflicted, and SHALL fail with `save_precondition`. When the state cannot be read, the save SHALL write nothing and SHALL keep the draft.

#### Scenario: Save after an external rewrite the server has not yet observed

- **WHEN** a file open with local edits is rewritten on disk by another program, and the user saves before any watch event for that rewrite reaches the server
- **THEN** the save fails with `save_precondition` and the file keeps the other program's content
- **AND** the session keeps the draft and reports a conflict

#### Scenario: Save after an external rewrite that keeps the file's size

- **WHEN** a file open with local edits is rewritten on disk with content of the same size and a new modification time, and the user saves
- **THEN** the save fails with `save_precondition` and the file keeps the rewritten content

#### Scenario: First save after a rewrite the client did not see

- **WHEN** a client read a file, the file is rewritten on disk, and the client then opens a server session and saves with the disk state it read as the base
- **THEN** the save fails with `save_precondition` and the file keeps the rewritten content

#### Scenario: Refused save shows the conflict banner

- **WHEN** the server refuses a Text, HEX or Document save with `save_precondition`
- **THEN** the panel keeps the draft and shows the conflict banner with Reload from disk and Keep local edits

#### Scenario: Consecutive saves from one session

- **WHEN** a user saves a file, edits it again, and saves again with no other writer
- **THEN** both saves succeed

#### Scenario: Save after keeping local edits

- **WHEN** a save failed with `save_precondition`, the user chooses Keep local edits, and the file does not change again
- **THEN** the next save succeeds and writes the local draft

#### Scenario: Another rewrite after keeping local edits

- **WHEN** the user chose Keep local edits and the file is rewritten again before the next save
- **THEN** that save fails with `save_precondition`

#### Scenario: Disk state cannot be read

- **WHEN** a save cannot read the file's current disk state
- **THEN** nothing is written, the draft is kept, and the panel reports the failure without showing the conflict banner

#### Scenario: Overlapping saves

- **WHEN** two saves of one file session overlap
- **THEN** they run one after the other and neither is refused as an external change

#### Scenario: Replacement with the same size and modification time

- **WHEN** a host that supplies file identity reports that the file was replaced by another with the same size and modification time, and the save declares the replaced file's state as its base
- **THEN** the save fails with `save_precondition` and nothing is written

#### Scenario: Disk state lost

- **WHEN** a session's watch found its file gone and the file then reappears with other content
- **THEN** a save that declares no base fails with `save_precondition` and nothing is written

#### Scenario: Edit during a save

- **WHEN** a newer draft is applied while a save is writing an older one
- **THEN** after the save the session stays dirty with the newer draft

### Requirement: File sessions record their disk state

The server's file session SHALL record the disk state it last read or wrote — size, modification time, and the host's file identity where the host supplies one — when it opens, reloads, or observes a change to a file and after each of its own saves.

#### Scenario: Own save becomes the recorded state

- **WHEN** a session saves a file
- **THEN** its recorded disk state is the state the save left on disk, so neither its next save nor the watch event of that save counts as an external change

### Requirement: Idle file sessions do not limit saves

A file session without an unsaved draft SHALL NOT cause an open to be refused at the server's file session limit. When the limit is reached, opening a file SHALL end the least recently used session without an unsaved draft, where every operation on a session counts as a use. The open SHALL be refused only when every session holds an unsaved draft. An ended session SHALL be answered `not_found`, as an unknown one is.

#### Scenario: Saving more distinct files than the session limit

- **WHEN** a server that stays up saves more distinct files than its file session limit, one after another
- **THEN** every save succeeds

#### Scenario: Unsaved drafts are never evicted

- **WHEN** the session limit is reached and a new file is opened while some sessions hold unsaved drafts
- **THEN** the server ends the least recently used clean session, and every unsaved draft is kept

#### Scenario: A session in use outlives an idle one

- **WHEN** the session limit is reached and an older clean session was read more recently than a newer clean session
- **THEN** the newer, idle session is the one ended

#### Scenario: Every session holds an unsaved draft

- **WHEN** every file session holds an unsaved draft and another file is opened
- **THEN** the open is refused with the file session limit error and no draft is discarded

#### Scenario: An ended session is not found

- **WHEN** a client sends an operation for a session the server ended
- **THEN** it is answered `not_found`

#### Scenario: A failed Text save leaves no server draft

- **WHEN** a Text save is refused, or fails with an error such as a storage failure
- **THEN** the panel keeps its draft and the server session holds no unsaved draft, so it can be ended when idle

#### Scenario: The Documentation view continues after its session ends

- **WHEN** the Documentation view autosaves a document whose server session was ended, and the reopened session holds no other draft
- **THEN** it opens the file again and the edit is saved through the new session, still checked against the disk state its draft is based on

#### Scenario: The Documentation view never overwrites another draft on reopen

- **WHEN** the Documentation view reopens an ended session and the session it gets holds another client's unsaved draft
- **THEN** its edit is refused and the other draft is kept

### Requirement: A saved file session keeps no file content

After a successful save a file session SHALL NOT retain the bytes it wrote. It SHALL read from disk the next time it needs the file's content.

#### Scenario: Patching after a save

- **WHEN** a session saves a file and a draft patch then needs the whole file
- **THEN** the session reads the file from disk

### Requirement: Releasing a project ends its file sessions

When a project is released on a server, the server SHALL end every file session of that project, folder and dirty sessions included. An operation that arrives later SHALL be answered `not_found`, and an operation in flight SHALL start no further read or write through them. A save whose bytes were already handed to storage completes. An open of a file in that project that is still resolving when the project is released SHALL NOT create a session.

#### Scenario: Project released with open sessions

- **WHEN** a project with clean, dirty and folder file sessions is released
- **THEN** each of its session ids answers `not_found`, its unsaved drafts are discarded without being written, its sessions no longer count toward the limit, and another project's sessions are unchanged

#### Scenario: Save in flight when the project is released

- **WHEN** a project is released while one of its file sessions is checking the disk before a save
- **THEN** the save fails and the file on disk is unchanged

#### Scenario: Open in flight when the project is released

- **WHEN** a project is released while an open of one of its files is resolving
- **THEN** the open fails and no session is created

### Requirement: Server watches drive open file sessions

A server watch event for an open file's path SHALL make the server's file session read the file's disk state again, and a state that differs from the session's recorded state SHALL be applied to the session as an external change. A watch event caused by the session's own save SHALL NOT be applied as an external change. An event SHALL reach only sessions of the same server, project and folder.

#### Scenario: Watch event for a rewritten dirty file

- **WHEN** the server observes a watch event for the path of an open file session with local edits whose file was rewritten
- **THEN** the session's disk revision advances and the session reports a conflict

#### Scenario: Watch event for a rewritten clean file

- **WHEN** the server observes a watch event for the path of an open clean file session whose file was rewritten
- **THEN** the session's disk revision advances and it reports no conflict

#### Scenario: Own save is not an external change

- **WHEN** the server observes the watch event that a session's own save caused
- **THEN** the session's disk revision and conflict state are unchanged by that event

#### Scenario: Stale restat overtaken by a save

- **WHEN** a watch-driven restat resolves after a save that started later has recorded its own state
- **THEN** the older restat changes nothing

#### Scenario: File opened through another path

- **WHEN** one file session was opened through two paths, such as a symlink and its target, and a watch event names either path
- **THEN** that session reads its disk state again

#### Scenario: Same path in another folder

- **WHEN** the server observes a watch event for a path in one folder of a project
- **THEN** a session for a different file open at the same relative path in another folder, or at the project root, is unchanged

### Requirement: Text saves keep the file's encoding bytes

A whole-file text save SHALL change only the bytes that encode the characters the user changed. A file that begins with a UTF-8 byte order mark SHALL keep that mark when saved from Text or Documentation, and the mark SHALL NOT appear as a character in the editor. A file without a byte order mark SHALL NOT gain one.

#### Scenario: Saving a file with a byte order mark

- **WHEN** a user opens a UTF-8 file that begins with the bytes `EF BB BF`, changes one character in Text and saves
- **THEN** the file on disk still begins with `EF BB BF`, every other byte is unchanged apart from the edited character, and the editor never showed the mark as a character

#### Scenario: Saving a Markdown file with a byte order mark from Documentation

- **WHEN** a user edits a BOM-prefixed Markdown file in Documentation and the edit is saved
- **THEN** the file on disk still begins with `EF BB BF`

#### Scenario: Clearing a file with a byte order mark

- **WHEN** a user deletes all the text of a BOM-prefixed file and saves
- **THEN** the file on disk contains only `EF BB BF`

#### Scenario: Saving a file without a byte order mark

- **WHEN** a user opens a valid UTF-8 file that does not begin with a byte order mark, edits it and saves
- **THEN** the saved file does not begin with a byte order mark

### Requirement: The check after a text save covers the byte order mark

After a save from Text, the panel SHALL read the file back with strict UTF-8 decoding and compare both the text and the presence of the byte order mark with what it saved. A mismatch SHALL fail the save and keep the draft dirty.

#### Scenario: A save that changes the byte order mark fails its check

- **WHEN** the file read back after a save has the expected text but its byte order mark differs from the draft's
- **THEN** the save fails with an error and the draft stays dirty

### Requirement: Text that is not valid UTF-8 opens in HEX

The file viewer SHALL edit a file as text only when its whole content decodes as UTF-8 with no malformed sequence. A file the server classified as text whose content is not valid UTF-8 SHALL be shown in HEX with its exact bytes, as binary data is, and SHALL NOT be written back from replacement text. This SHALL apply when the file is first opened, when it changes on disk while open, and when the user chooses Reload from disk. Content that does not decode SHALL NOT be reported as a load failure.

#### Scenario: Invalid UTF-8 past the classification sample

- **WHEN** a user opens a file the server classified as text whose first byte that is not valid UTF-8 lies beyond the bytes the server inspected
- **THEN** the panel shows the file in HEX with its exact bytes and no save writes `EF BF BD` in place of the invalid byte

#### Scenario: An open text file is rewritten with invalid UTF-8

- **WHEN** a file open in Text is changed on disk so that it is no longer valid UTF-8 and the panel reloads it
- **THEN** the panel shows the file in HEX and keeps showing HEX while the file stays unchanged

#### Scenario: A read-only tab of a file that is not valid UTF-8

- **WHEN** a user opens a read-only grant tab for a file the server classified as text that is not valid UTF-8
- **THEN** the tab shows the file in read-only HEX rather than a load error

### Requirement: Markdown preview hides HTML comments

A rendered Markdown preview SHALL display nothing for an HTML comment, in block or inline position, and SHALL render the content around it as normal. Other raw HTML SHALL keep the preview's sanitized rendering, and a comment inside code SHALL remain code.

#### Scenario: Block and inline comments
- **WHEN** previewed Markdown contains a comment on its own lines, a multi-line comment, or a comment inside a paragraph
- **THEN** the comment is not displayed and the surrounding content renders

#### Scenario: Text after a comment on the same line
- **WHEN** a line starts with a comment followed by text, such as `<!-- note --> visible`
- **THEN** the text is displayed and the comment is not

#### Scenario: Comment inside code
- **WHEN** a comment appears in a fenced code block or inline code span
- **THEN** it is displayed as code

### Requirement: Markdown preview renders HTML images

A rendered Markdown preview SHALL render an HTML `<img>` tag as an image, self-closing or open, alone on a line or inside a paragraph. Its `src` SHALL resolve exactly as a Markdown image's does, including in a tab opened through a single-file grant. A tag with no `src`, or one a Markdown image would refuse, SHALL render nothing. Raw HTML other than `<img>` tags and comments SHALL stay escaped, and a tag in code SHALL remain code.

#### Scenario: A relative image
- **WHEN** `docs/guide/README.md` contains `<img src="shot.png" width="400">` and is previewed
- **THEN** an image loaded from `docs/guide/shot.png`, 400 pixels wide, is displayed in place of the tag

#### Scenario: Project-root and escaping sources
- **WHEN** a previewed file contains `<img src="/img/logo.png">` and `<img src="../../outside.png">` that climbs out of the project
- **THEN** the first resolves from the project root and the second loads nothing

#### Scenario: Unsafe or missing sources
- **WHEN** an `<img>` tag has `src="javascript:alert(1)"`, an entity-encoded `src="&#106;avascript:alert(1)"`, or no `src`
- **THEN** that tag renders nothing, and a line holding only that tag leaves no empty paragraph

#### Scenario: A repeated attribute
- **WHEN** an `<img>` tag has `src="javascript:alert(1)"` followed by `src="safe.png"`
- **THEN** the tag renders nothing

#### Scenario: Other HTML stays escaped
- **WHEN** previewed Markdown contains `<b>bold</b>` next to an `<img>` tag, or `<img>` inside inline code or a fenced code block
- **THEN** the `<b>` tag and the code are displayed as text and only the image tag outside code renders

### Requirement: Markdown preview HTML image attributes

A previewed HTML image SHALL keep only the tag's `src`, `alt`, `title`, `width` and `height`. When an attribute is repeated, only its first occurrence SHALL count, even when that one is refused. It SHALL keep `width` and `height` only when they are whole pixels or a percentage, and it SHALL never be stretched out of its aspect ratio when the preview is narrower than its width.

#### Scenario: Attributes are sanitized
- **WHEN** an `<img>` tag carries `onerror`, `style`, or a `width` that is not a number
- **THEN** none of them reaches the rendered preview

#### Scenario: Text values are kept
- **WHEN** an `<img>` tag has `alt="A &quot;b&quot;"`, a `title`, and a web `src` with `&amp;` in its query
- **THEN** the image shows that `alt` and `title` decoded, and loads the URL with `&` in its query

#### Scenario: A wide image in a narrow preview
- **WHEN** an image with `width="1600" height="800"` is previewed in a narrower pane
- **THEN** it is scaled to the pane's width without changing its aspect ratio

### Requirement: Terminal-path read grants

A terminal-path read grant SHALL name exactly one canonical regular file and SHALL be bound to the server, the project, the client and the connection it was issued to. The server SHALL issue a connection at most one grant per project and canonical path, returning the existing grant when asked again, and SHALL hold a bounded number of grants per connection, evicting the oldest.

#### Scenario: Asking twice for the same file

- **WHEN** a connection opens the same outside file twice
- **THEN** the server returns the same grant

#### Scenario: Grant from another connection

- **WHEN** a request presents a grant issued to another connection, project or server
- **THEN** the server rejects it

### Requirement: Releasing terminal-path read grants

The server SHALL release a grant when its connection asks, when the connection closes, when the project closes, and when the terminal that issued it moves to another project.

#### Scenario: Connection closes

- **WHEN** the connection that holds grants closes
- **THEN** its grants are released and no other connection can use them

### Requirement: Reads a grant allows

Each operation made with a grant SHALL re-canonicalise the granted path and SHALL be rejected unless it still resolves to the same canonical regular file. A grant SHALL be accepted only by preview metadata, content capability, content range, text, HEX, preview and text-index reads of its own file. Grant reads SHALL work in a project without a root folder.

#### Scenario: Granted file replaced by a symlink

- **WHEN** the granted path is replaced by a symlink to another file after the grant was issued
- **THEN** the next read with the grant is rejected

#### Scenario: Grant in a rootless project

- **WHEN** a terminal in a project with no root folder opens an outside file
- **THEN** the grant's reads succeed

### Requirement: Operations that refuse a grant

Every file operation other than the reads a grant allows SHALL reject a request that carries a grant. That includes saves, edit sessions, sparse saves, listing, search, folder size, tasks, create, rename, delete, Git diff, mutation revision, watches, language intelligence, documentation and MDX. A request that carries both a grant and a folder SHALL be rejected.

#### Scenario: Write with a grant

- **WHEN** a client presents a grant to a save, edit session, sparse save, rename, delete or create operation
- **THEN** the server rejects it and changes nothing

#### Scenario: Neighbouring file through a grant

- **WHEN** a client presents a grant with a path other than the granted file, or to list, search or size its directory
- **THEN** the server rejects it

### Requirement: Read-only file tabs

A file tab opened through a grant SHALL be read-only in every view: Text, Performant text and HEX SHALL accept no edits, and no save SHALL be offered or registered. The tab SHALL say it is read-only and show the file's full canonical path, truncated from the start so the file name stays visible. When its grant is no longer valid the tab SHALL show the shared load-failure state.

#### Scenario: Editing a granted file

- **WHEN** a user types in the Text, Performant text or HEX view of a grant tab, or presses the save shortcut
- **THEN** nothing is edited or saved

#### Scenario: Grant lost while open

- **WHEN** the connection that holds a tab's grant reconnects or the grant is evicted
- **THEN** the tab shows the shared load-failure state

### Requirement: Grant tab presentation

A grant tab SHALL NOT offer Diff or the Documentation, task and live MDX presentations, and SHALL open a Markdown or MDX file in Preview. It SHALL NOT watch the file or start language intelligence. Previews SHALL load only the granted file's content through the server, SHALL NOT fall back to a client `file://` URL, and links in a Markdown preview SHALL NOT open sibling files.

#### Scenario: Previewing a granted image

- **WHEN** a grant tab shows an image outside the project
- **THEN** the image preview is shown with no edit or save action

#### Scenario: Granted Markdown

- **WHEN** a grant tab opens a Markdown file
- **THEN** it opens in Preview and offers no Documentation editor

### Requirement: Diff rows fit the pane

Every Diff row SHALL span the width of the pane, and the two sides of a side-by-side row SHALL be equal in width. A line longer than its code column SHALL wrap inside that column under its line number and sign, and its row SHALL grow to fit. Diff SHALL NOT scroll sideways.

#### Scenario: A long line wraps in its column

- **WHEN** a diff contains a line wider than its code column, in either layout
- **THEN** the line wraps inside its column, its row is tall enough for every wrapped line, and no row overlaps the next

#### Scenario: Rows stay aligned

- **WHEN** a side-by-side diff contains a line wider than its code column
- **THEN** every row is the width of the pane, both sides of every row are the same width, and the pane does not scroll sideways
