# documentation-sidebar-and-editor Specification

## Purpose

Define the per-project Documentation pane that discovers Markdown and MDX files under the project root and the Documentation panel presentation that provides rich MDXEditor editing, isolated live preview, and debounced autosave over server-owned file identity.

## Requirements

### Requirement: Documentation capability scope

Each project SHALL expose a Documentation pane that recursively discovers Markdown and MDX files under the project root and presents them as a focused, folder-grouped document tree. Opening a document SHALL create a dockable Documentation panel with a rich MDXEditor editing surface, live browser preview, and debounced autosave. Documentation SHALL be a distinct presentation from the general-purpose file viewer while reusing its server-owned file identity, revision, draft, conflict, save, and watch guarantees. Executable previews SHALL use the isolated MDX browser runtime.

#### Scenario: Opening a document
- **WHEN** a user selects a document in the Documentation pane
- **THEN** a dockable Documentation panel opens with rich editing, live preview, and debounced autosave over the server-owned file session

### Requirement: Documentation pane placement and persistence

Documentation SHALL live in the Documentation sidebar group as a collapsible, vertically resizable pane. Additional panes in that group SHALL be reorderable with it, and its height and collapse state SHALL persist with the project, subject to the pane auto-expanding on its first visit in an app session. The pane SHALL appear for every project, and its order, height, collapse state, and folder expansion state SHALL persist with that project without changing project files or another project's sidebar.

#### Scenario: Resizing and collapsing
- **WHEN** a user resizes, collapses, or reorders the Documentation pane
- **THEN** the choice persists with that project and does not change project files or another project's sidebar

#### Scenario: Every project has the pane
- **WHEN** any project is opened
- **THEN** the Documentation pane is present in its Documentation sidebar group

### Requirement: Documentation pane defaults and stored-state normalization

Settings SHALL carry explicit defaults for the Documentation pane's collapsed state and height. Stored settings and stored project state that do not contain the Documentation pane SHALL normalize to exactly one collapsed Documentation pane appended once to the existing order, and SHALL NOT reorder, duplicate, or remove any other pane. Documentation folder expansion SHALL persist per project through the same server-owned state ownership as other expanded sidebar entries and SHALL NOT be written into project files.

#### Scenario: Stored state without the pane
- **WHEN** stored settings or stored project state contain no Documentation pane
- **THEN** exactly one collapsed Documentation pane is appended to the existing order
- **AND** no other pane is reordered, duplicated, or removed

#### Scenario: Folder expansion persistence
- **WHEN** a user expands Documentation folders in a project
- **THEN** the expansion persists with that project through server-owned state and no project file is modified

### Requirement: Document tree contents and ordering

The pane SHALL recursively list `.md` and `.mdx` files beneath the exact project root, with extension matching following the environment's filename case rules. Only folders containing a matching document at some descendant depth SHALL appear. Folders SHALL sort before documents, and each group SHALL sort by display title using a stable locale-aware order with the canonical relative path as its tie-breaker.

#### Scenario: Folder with no documents
- **WHEN** a folder contains no `.md` or `.mdx` file at any descendant depth
- **THEN** it does not appear in the tree

#### Scenario: Sorting
- **WHEN** the tree renders a folder's children
- **THEN** folders sort before documents and each group sorts by display title in a stable locale-aware order, tie-broken by canonical relative path

### Requirement: Ignore rules and symlink containment

The tree SHALL respect the configured project file-ignore rules and SHALL skip `.git`, dependency, generated-output, hidden, and other configured ignored directories by default. Symlinks SHALL NEVER be followed outside the canonical project scope.

#### Scenario: Ignored directory
- **WHEN** a documentation file lies inside `.git`, a dependency directory, generated output, a hidden directory, or another configured ignored directory
- **THEN** it does not appear in the tree

#### Scenario: Escaping symlink
- **WHEN** a symlink points outside the canonical project scope
- **THEN** it is not followed

### Requirement: Tree row behaviour

Folder rows SHALL expand and collapse without opening a tab. Document rows SHALL expose their project-relative location accessibly when the display title differs from the filename. A manual refresh SHALL be available whenever no catalog build is in flight, so that the tree can be rescanned when filesystem observation is unavailable or when the user wants an immediate rescan.

#### Scenario: Expanding a folder
- **WHEN** a user expands or collapses a folder row
- **THEN** no tab opens

#### Scenario: Title differs from filename
- **WHEN** a document's display title differs from its filename
- **THEN** its project-relative location is exposed accessibly

#### Scenario: Manual refresh
- **WHEN** observation is unavailable or a user requests a rescan, and no catalog build is in flight
- **THEN** manual refresh is available

### Requirement: Server-side discovery

Recursive discovery, metadata extraction, ignore handling, and observation SHALL run on the exact project's environment adapter under Terminay Server. The renderer and browser clients SHALL NEVER recursively inspect a host filesystem.

#### Scenario: Building the catalog
- **WHEN** the document catalog is built
- **THEN** discovery, metadata extraction, ignore handling, and observation run on the project's environment adapter under the server, not in a client

### Requirement: Bounded discovery

Discovery SHALL be bounded by entry count, depth, bytes inspected, elapsed time, and cancellation. A partial result SHALL be explicit and SHALL remain navigable.

If a descendant folder is unreadable during enumeration, discovery SHALL skip its subtree and return the documents discovered within the scan bounds in a partial catalog. If skipped folders are the only cause, it SHALL report `unreadable_directory` without a next cursor.

#### Scenario: Bound reached
- **WHEN** discovery exceeds its entry, depth, byte, or time bound, or is cancelled
- **THEN** the partial result is explicitly marked and remains navigable

#### Scenario: Unreadable folder alongside readable documents
- **WHEN** the server fails to list a descendant folder before discovering readable Markdown or MDX documents elsewhere in the project
- **THEN** it returns the readable documents in a partial catalog marked `unreadable_directory`, with no next cursor if discovery reaches the end

#### Scenario: Project root listing fails
- **WHEN** the server fails to list the project root
- **THEN** the catalog request reports the failure

#### Scenario: Discovery stops after skipping an unreadable folder
- **WHEN** a scan limit is reached or discovery is cancelled after skipping an unreadable folder
- **THEN** the catalog reports the limit or cancellation and any associated continuation cursor

### Requirement: Document catalog query

The server SHALL own document discovery and expose it as one bounded catalog query taking a project identity, an optional known catalog revision, and bounded paging options. Its metadata SHALL report the catalog revision, scanned entry and file counts, a partial reason when limits stopped the scan, a next cursor when more records remain, and the root observation capability. Its body SHALL carry a bounded structured list of folder and document records, where a document record contains its project-relative path, its `md` or `mdx` extension, its display title, whether that title came from frontmatter or the filename, and a bounded diagnostic when title parsing failed. The client SHALL NOT discover documents by repeatedly expanding file-explorer directories.

When a page reaches a resumable scan or result limit, the catalog SHALL provide a continuation cursor if the scan can make forward progress. Reusing the cursor SHALL continue from the page's traversal boundary without charging previously processed entries against the new page's entry budget. Across pages of a static project, the client SHALL list each discovered document path once and preserve the document tree's display ordering. Subtrees outside the allowed depth SHALL be skipped and their omission SHALL keep the merged result partial.

#### Scenario: Requesting a project catalog
- **WHEN** a client requests the document catalog for a project
- **THEN** it receives the catalog revision, scanned entry and file counts, any partial reason, any next cursor, the root observation capability, and a bounded list of folder and document records

#### Scenario: Document record contents
- **WHEN** a document record is returned
- **THEN** it carries the project-relative path, the `md` or `mdx` extension, the display title, the title source, and any bounded title diagnostic

#### Scenario: Catalog limits reached
- **WHEN** traversal depth, entry count, file count, inspected bytes, result bytes, or duration reaches its bound
- **THEN** the result is marked partial with its reason and any next cursor

#### Scenario: Cross-project request
- **WHEN** a catalog query names a project the authenticated client is not authorized for
- **THEN** the request is rejected and no records are returned

#### Scenario: Titles sort differently from paths

- **WHEN** the catalog reaches its file or result limit and a page's display titles sort differently from traversal order
- **THEN** the next page continues from the traversal boundary and paging returns every matching document path once

#### Scenario: No documents before an entry boundary

- **WHEN** an entry-limited page scans only non-document entries
- **THEN** the page includes a cursor and subsequent pages can reach documents beyond that boundary

#### Scenario: Pages contain overlapping paths

- **WHEN** the client combines catalog pages that repeat a document path
- **THEN** the tree lists that path once and keeps distinct paths even if their display titles match

#### Scenario: A document cannot fit into a page

- **WHEN** a document and its ancestor folder records exceed an empty page's result bounds
- **THEN** discovery stops with a terminal partial result if that document is next on an empty page

#### Scenario: A subtree exceeds the scan depth during pagination

- **WHEN** a subtree exceeds the depth bound and the scan later reaches a resumable page boundary
- **THEN** discovery can continue to documents in later eligible subtrees and the merged catalog remains partial

#### Scenario: The client cannot continue

- **WHEN** the client reaches its request bound or receives a repeated cursor while paging a partial catalog
- **THEN** it stops requesting pages and the merged catalog remains partial

### Requirement: Frontmatter title metadata

The catalog SHALL read only a bounded document prefix to determine metadata. YAML frontmatter `title` SHALL supply the display title when it is a non-empty string. Other frontmatter fields SHALL remain intact and SHALL NOT become filesystem or application authority.

#### Scenario: Valid title frontmatter
- **WHEN** a document's YAML frontmatter contains a non-empty `title` string
- **THEN** that value becomes the display title

#### Scenario: Other frontmatter fields
- **WHEN** frontmatter contains fields other than `title`
- **THEN** they remain intact and confer no filesystem or application authority

### Requirement: Filename title fallback

Without a usable frontmatter title, the filename without `.md` or `.mdx` SHALL be split on separators and common camel-case boundaries and displayed in title case. The underlying filename and canonical path SHALL NEVER change implicitly. Malformed or oversized frontmatter SHALL fall back to the filename title and SHALL expose a bounded diagnostic without hiding the document.

#### Scenario: No frontmatter title
- **WHEN** a document has no usable frontmatter title
- **THEN** its filename without extension is split on separators and camel-case boundaries and displayed in title case, leaving the filename and canonical path unchanged

#### Scenario: Malformed frontmatter
- **WHEN** frontmatter is malformed or oversized
- **THEN** the filename title is used, a bounded diagnostic is exposed, and the document is still listed

### Requirement: Incremental catalog updates

Server-owned watch events SHALL incrementally add, remove, move, retitle, and regroup documents. Atomic saves, rename and delete, temporary root loss, watch overflow, and resync SHALL follow the existing Explorer observation contract. An external metadata or filename change SHALL preserve unrelated expanded folders, selection, and open panels.

#### Scenario: External rename
- **WHEN** a document is renamed or retitled outside Terminay
- **THEN** the tree updates incrementally while unrelated expanded folders, selection, and open panels are preserved

#### Scenario: Watch overflow
- **WHEN** watch events overflow or the root is temporarily lost
- **THEN** the existing Explorer observation contract governs resync

### Requirement: Coalesced catalog refresh from root observation

Catalog invalidation SHALL use the existing project-root observation subscription. An ordinary watch event SHALL schedule one coalesced catalog refresh and SHALL NOT clear the last good tree while it is in flight. A watch overflow or resync SHALL discard incremental assumptions and fetch a fresh catalog. A stale in-flight catalog response SHALL be rejected rather than applied. Subscriptions and pending refresh timers SHALL be cancelled when the project, root, or server changes.

#### Scenario: Burst of watch events
- **WHEN** several watch events arrive in quick succession
- **THEN** one coalesced catalog refresh is scheduled and the last good tree stays visible until it resolves

#### Scenario: Watch overflow
- **WHEN** the watch subscription reports overflow or resync
- **THEN** incremental assumptions are discarded and a fresh catalog is fetched

#### Scenario: Stale response
- **WHEN** a catalog response arrives for a superseded request
- **THEN** it is rejected rather than applied

#### Scenario: Project or server changes
- **WHEN** the project, root, or server changes
- **THEN** the observation subscription and any pending refresh timer are cancelled

### Requirement: Documentation panel height allocation

The Documentation panel SHALL allocate its available height only to the surfaces it is currently presenting. When no live preview is displayed, the editing surface — toolbar and reading canvas together — SHALL occupy the panel's full available height at every viewport size, and the panel SHALL NOT reserve height for an absent preview. The stacked arrangement used at narrow viewports SHALL apply only when the editor and a live preview are presented together, and the boundary drawn between them SHALL be present only in that arrangement.

#### Scenario: Markdown document at a phone-sized viewport

- **WHEN** a Documentation panel presenting only the editor is displayed at a phone-sized viewport
- **THEN** the editing surface fills the panel's available height, and its toolbar and reading canvas are visible and scrollable

#### Scenario: Editor and preview at a narrow viewport

- **WHEN** a Documentation panel presenting both the editor and a live preview is displayed at a narrow viewport
- **THEN** the editor and the preview stack vertically, each retaining usable height, separated by a visible boundary

#### Scenario: No boundary without a preview

- **WHEN** a Documentation panel presents the editor without a live preview
- **THEN** no editor-to-preview boundary is drawn, at any viewport size

### Requirement: Canonical Documentation panel identity

Selecting a document SHALL open or focus one canonical Documentation panel for that project file, and repeated opens SHALL NOT create duplicate Documentation panels. A normal File Viewer panel and a Documentation panel for the same canonical file SHALL NOT coexist. Opening the file through any surface SHALL focus the existing canonical file panel. If the request names a presentation or a File Viewer mode, the panel SHALL switch to it; if the request names neither, the panel SHALL keep its current presentation. A switch SHALL NOT replace the panel's server-owned file session or draft.

#### Scenario: Reopening a document
- **WHEN** a user selects an already open document
- **THEN** the existing Documentation panel is focused rather than duplicated

#### Scenario: Opening from Explorer
- **WHEN** a file already open in Documentation mode is opened from Explorer
- **THEN** the existing canonical file panel is focused and stays in Documentation mode

#### Scenario: Opening with a requested File Viewer mode
- **WHEN** a file already open in Documentation mode is opened with a requested File Viewer mode, such as Diff from Git changes
- **THEN** pending Documentation edits are flushed
- **AND** the existing canonical file panel switches to the File Viewer presentation in that mode, keeping its server-owned file session and draft

### Requirement: Documentation panel presentation and title

Documentation panels SHALL support the normal Dockview focus, close, split, drag, reorder, native-window, and responsive web presentations allowed by the project's environment boundary. The tab title SHALL use the current frontmatter title with the same filename fallback as the tree, and a title change SHALL update the tree and tab after the corresponding draft or save revision becomes authoritative.

#### Scenario: Editing the frontmatter title
- **WHEN** a user changes the frontmatter title and the corresponding revision becomes authoritative
- **THEN** the tree entry and tab title update

### Requirement: Link handling

Project-relative `.md` and `.mdx` links SHALL open in Documentation mode. External links SHALL use the normal external-link policy.

#### Scenario: Following a relative document link
- **WHEN** a user follows a project-relative `.md` or `.mdx` link
- **THEN** the target opens in Documentation mode

#### Scenario: Following an external link
- **WHEN** a user follows an external link
- **THEN** the normal external-link policy applies

### Requirement: Rich editing capabilities

The editing surface SHALL use MDXEditor and SHALL provide the Markdown/MDX-safe capabilities represented by its supported plugins, including headings, emphasis, lists, quotes, thematic breaks, links, images, tables, code blocks, frontmatter, directives and admonitions, JSX, search and replace, undo and redo, Markdown shortcuts, Sandpack-style live code-block editors, and source and diff modes where supported. First-party MDXEditor capabilities SHALL be enabled when their required execution fits the MDX browser-runtime boundary.

#### Scenario: Using a rich capability
- **WHEN** a user applies a supported MDXEditor capability such as a table, code block, or directive
- **THEN** the document is edited through that capability

#### Scenario: Capability requiring unsafe execution
- **WHEN** an MDXEditor capability would require execution outside the MDX browser-runtime boundary
- **THEN** it is not enabled

### Requirement: Toolbar behaviour

The toolbar SHALL expose the supported rich editing actions with accessible names, keyboard operation, overflow behaviour, and a compact responsive layout. Inserting an admonition from the toolbar, including `info`, SHALL create an editable directive using the matching registered rich-editor descriptor.

#### Scenario: Inserting an admonition
- **WHEN** a user inserts any admonition type, including `info`, from the toolbar
- **THEN** an editable directive is created from the matching registered descriptor without disrupting another panel or terminal

#### Scenario: Narrow toolbar
- **WHEN** the panel is narrow
- **THEN** the toolbar uses its compact responsive layout with overflow, keeping accessible names and keyboard operation

### Requirement: Reading canvas typography and rhythm

Rich text SHALL use the application's Open Sans reading face, a comfortable body line height, and deliberate vertical rhythm for headings, paragraphs, lists, quotes, code, and tables. Task-list controls SHALL remain visually distinct to the left of their labels with a consistent readable gutter. The reading canvas SHALL use a compact leading inset and SHALL expand fluidly at desktop widths without producing edge-to-edge prose, then SHALL tighten its type and margins at narrower breakpoints. After the final block, the canvas SHALL retain scrollable trailing space equal to 80% of the Documentation tab height. Editor controls and popup menus SHALL use the same palette as the Documentation surface, which follows the appearance.

#### Scenario: Reading at desktop width
- **WHEN** a Documentation panel is wide
- **THEN** the reading canvas expands fluidly without edge-to-edge prose

#### Scenario: Task list rendering
- **WHEN** a Markdown task list is displayed
- **THEN** each checkbox sits to the left of, and is clearly separated from, its label by a consistent gutter

#### Scenario: Scrolling to the end
- **WHEN** a user scrolls past the final block
- **THEN** trailing space equal to 80% of the Documentation tab height remains scrollable

#### Scenario: Opening a toolbar dropdown
- **WHEN** a user opens an editor control or popup menu
- **THEN** it uses the same palette as the Documentation surface

### Requirement: Table presentation

Rich table cells SHALL use the Documentation palette and readable row sizing. Structural row, column, and add controls SHALL remain visually quiet until their relevant edge is hovered or focused instead of filling an empty table with persistent icons.

#### Scenario: Empty table
- **WHEN** a table has no hovered or focused edge
- **THEN** its structural row, column, and add controls stay quiet rather than showing persistent icons

### Requirement: Documentation status bar

The Documentation status bar SHALL report the file size and sync state and SHALL NOT label the rich editor as Monaco.

#### Scenario: Status bar contents
- **WHEN** a Documentation panel is open
- **THEN** the status bar shows file size and sync state without naming the editor as Monaco

### Requirement: Fenced code block editing

Inserting a fenced code block SHALL open a registered CodeMirror editor in the appearance's palette and SHALL NEVER take down the surrounding rich editor.

#### Scenario: Inserting a code block
- **WHEN** a user inserts a fenced code block
- **THEN** a registered CodeMirror editor in the appearance's palette opens inside the surrounding rich editor, which continues to function

### Requirement: Soft line break rendering

The rich text surface SHALL render a Markdown soft line break — a single newline inside a paragraph, list item, heading, table cell, or block quote — as a space, matching the live preview and standard Markdown rendering. A hard line break SHALL continue to render as a line break. Whitespace a user types SHALL remain significant: consecutive spaces and a trailing space at the end of a line SHALL stay visible and editable in the rich text surface.

#### Scenario: Paragraph wrapped across source lines
- **WHEN** a document contains a paragraph whose source is wrapped over several lines separated by single newlines
- **THEN** the rich text surface shows it as continuous prose with a space at each wrap, breaking only where the surface itself runs out of width
- **AND** the live preview and the rich text surface show the same paragraph breaks

#### Scenario: Blank line between paragraphs
- **WHEN** two blocks of text are separated by a blank line
- **THEN** the rich text surface shows them as separate paragraphs

#### Scenario: Hard line break
- **WHEN** a paragraph contains a hard line break
- **THEN** the rich text surface shows a line break at that point

#### Scenario: Code keeps its own line breaks
- **WHEN** a document contains a fenced code block, or is shown in source or diff mode
- **THEN** every line break in it is preserved exactly as written

#### Scenario: Typing significant whitespace
- **WHEN** a user types consecutive spaces, or a space at the end of a line
- **THEN** that whitespace remains visible and the caret stays where the user put it

#### Scenario: Caret movement across a wrap
- **WHEN** a user moves the caret, selects, or deletes across a point where the source wraps
- **THEN** the text behaves as a single continuous paragraph

### Requirement: Reading a document never rewrites it

The rich text surface may respell a document in memory for display, on parsing it and afterwards. The Documentation panel SHALL NOT treat any report of the document as an edit until the user makes an editing gesture in the editor. Opening, reading, changing views of, and closing a document without an edit SHALL leave its bytes on disk unchanged and SHALL NOT put it into an unsaved state. A document reloaded from disk SHALL be unedited until the next editing gesture.

#### Scenario: Opening a hand-wrapped document
- **WHEN** a user opens a document whose paragraphs are wrapped over several source lines and does not type
- **THEN** the file on disk is unchanged after the autosave delay has passed
- **AND** the document is not reported as having unsaved changes

#### Scenario: Opening a document the editor respells after parsing it
- **WHEN** a user opens, from the file explorer or the Documentation pane, a document containing a URL in an inline code span, `*` list markers, a table, frontmatter, or a fenced code block, and does not edit it
- **THEN** the file on disk is unchanged after the autosave delay has passed, even when the editor respells or transforms the document in memory after parsing it
- **AND** the document is not reported as having unsaved changes

#### Scenario: Leaving the Document view without editing
- **WHEN** a user opens a document, switches the file panel to Text and back to Document, and does not edit it
- **THEN** the file on disk is unchanged

#### Scenario: Gestures that are not edits
- **WHEN** a user clicks into the document's text, moves the caret, scrolls, selects, copies, searches, tabs between controls, zooms, uses the save or close shortcut, or switches between rich text, source, and diff by pointer or keyboard, and does not otherwise edit
- **THEN** no report the editor makes is saved

#### Scenario: Editing gestures
- **WHEN** the first thing a user does in a freshly opened document is type, delete, paste, cut, drop content, use an editing shortcut such as bold or undo, press an editing toolbar button, choose an option in an editing menu or dialog, resize an image, or toggle a task checkbox
- **THEN** the change is saved by autosave, even if it is the only change the editor reports

#### Scenario: Reload from disk without editing
- **WHEN** a document that has not been edited since it was loaded is reloaded from disk after it changed there, and the user does not edit it
- **THEN** the editor's respelling of the reloaded document is not saved

#### Scenario: Closing without typing
- **WHEN** a user opens a document and closes it without typing
- **THEN** no save is performed and the file on disk is unchanged

### Requirement: Saving writes the document as the rich text surface holds it

When a user edits a document, the save SHALL write the whole document as the rich text surface holds it, including every respelling the surface made since the document was opened: a paragraph wrapped over several source lines is one paragraph on one line, and list markers, table padding, and recognized links are written in the surface's own spelling. The words of the prose SHALL be unchanged.

#### Scenario: Editing a hand-wrapped document
- **WHEN** a user types into a document whose paragraphs are wrapped over several source lines
- **THEN** the saved file holds each of those paragraphs on a single line with the same words

#### Scenario: The first edit accepts the respelling
- **WHEN** a user makes the first edit to a document the editor respelled on opening
- **THEN** autosave writes the whole document as the editor holds it, with the edit and the respelling

#### Scenario: Structure is not reflowed
- **WHEN** such a document is saved
- **THEN** its headings, lists, tables, code blocks, and blank-line paragraph boundaries are still present and separate

### Requirement: Lossless source handling

Source constructs that have no rich visual editor SHALL remain losslessly editable in source mode or an appropriate structured placeholder. Switching rich, source, diff, and preview presentations SHALL NOT discard a draft.

#### Scenario: Unsupported construct
- **WHEN** a document contains a construct with no rich visual editor
- **THEN** it remains losslessly editable in source mode or through a structured placeholder

#### Scenario: Switching presentation
- **WHEN** a user switches between rich, source, diff, and preview
- **THEN** the draft is retained

### Requirement: Markdown and MDX format boundary

Markdown documents SHALL NOT gain MDX syntax merely by being opened. If a user introduces MDX-only syntax into a `.md` file, the editor SHALL explain the format mismatch and SHALL offer an explicit rename to `.mdx`; it SHALL NOT silently rename the file or strip syntax.

#### Scenario: Opening a .md file
- **WHEN** a `.md` document is opened
- **THEN** no MDX syntax is introduced

#### Scenario: MDX syntax typed into a .md file
- **WHEN** a user introduces MDX-only syntax into a `.md` file
- **THEN** the editor explains the mismatch and offers an explicit rename to `.mdx` without silently renaming or stripping content

### Requirement: Project images and assets

Relative project images and assets SHALL resolve from the document folder through server-authorized resource identities. Image insertion that creates or copies a project file SHALL be an explicit filesystem mutation with normal project scope validation. Rich-editor images SHALL preserve their intrinsic aspect ratio and SHALL shrink to fit the Documentation canvas when they are wider than it.

#### Scenario: Rendering a relative image
- **WHEN** a document references a relative project image
- **THEN** it resolves from the document folder through a server-authorized resource identity, preserving aspect ratio and shrunk to fit the canvas

#### Scenario: A small image
- **WHEN** a document shows an image narrower than the canvas
- **THEN** the image keeps its own size

#### Scenario: Inserting an image file
- **WHEN** image insertion creates or copies a project file
- **THEN** it is an explicit filesystem mutation subject to normal project scope validation

### Requirement: Preview isolation

The executable preview SHALL always be rendered through the isolated MDX browser runtime. The MDXEditor editing surface SHALL NEVER evaluate project imports inside Terminay's main renderer.

#### Scenario: Previewing an MDX document
- **WHEN** an MDX document with project imports is previewed
- **THEN** evaluation occurs only in the isolated MDX browser runtime, never in Terminay's main renderer

### Requirement: Documentation autosave debounce

Documentation mode SHALL autosave after one second without an editor change. Continued typing SHALL reset the debounce and SHALL NOT create overlapping saves. Autosave SHALL use the shared server-owned file session and SHALL declare the expected disk and draft revisions, preserving atomic-write, canonical-path, size, authorization, and environment guarantees from the file viewer.

#### Scenario: Pausing typing
- **WHEN** a user stops editing for one second
- **THEN** an autosave runs against the shared server-owned file session declaring expected disk and draft revisions

#### Scenario: Continuous typing
- **WHEN** a user keeps typing
- **THEN** the debounce resets and no overlapping saves are issued

### Requirement: Autosave status reporting

Routine autosave state SHALL be reported by the shared bottom status bar, and the rich editor SHALL NOT add a second `Saving`, `Saved`, or `Unsaved changes` row above its toolbar. Contextual notices SHALL remain available for conflicts, failures, preview diagnostics, and cancellable work. A successful save SHALL advance the base revision and SHALL clear dirty state only when the document still equals the content it saved.

#### Scenario: Routine save
- **WHEN** an autosave succeeds and nothing was typed while it was in flight
- **THEN** the shared bottom status bar reports it, the base revision advances, dirty state clears, and no duplicate status row appears above the toolbar

#### Scenario: Conflict or failure
- **WHEN** a save conflicts or fails
- **THEN** a contextual notice is presented

### Requirement: Flush on blur, presentation change, and close

Blur, presentation changes, and an attempted close SHALL request an immediate flush of a pending debounce. Closing SHALL wait for the bounded in-flight result; a failure or conflict SHALL keep the draft and SHALL ask whether to keep the panel open or close while retaining the server-owned draft.

#### Scenario: Closing with pending changes
- **WHEN** a user closes a Documentation panel with a pending debounce
- **THEN** the save flushes immediately and the close waits for the bounded in-flight result

#### Scenario: Close-time save failure
- **WHEN** the flushed save fails or conflicts on close
- **THEN** the draft is retained and the user is asked whether to keep the panel open or close

### Requirement: Save serialization

A slow save SHALL serialize later editor revisions and SHALL save the newest pending revision next. An older completion SHALL NOT mark newer unsaved content saved, and SHALL NOT replace the editor's content with the content it saved.

#### Scenario: Editing during a slow save
- **WHEN** a user edits while a save is in flight
- **THEN** the newest pending revision is saved next and the older completion does not mark it saved

#### Scenario: Text typed during an autosave stays in the editor
- **WHEN** an autosave completes after the user has typed more
- **THEN** the editor keeps the newer text, the document stays unsaved, and the newer text is saved by the next autosave

### Requirement: Self-write event reconciliation

A successful autosave SHALL retain a bounded history of exact written file revisions while delayed filesystem observations settle. Duplicate delayed self-write events from an earlier save SHALL remain acknowledged after the user begins a later edit and SHALL NEVER enter the external-conflict flow.

#### Scenario: Delayed self-write event
- **WHEN** a delayed filesystem event for an earlier autosave arrives after the user has begun a later edit
- **THEN** it is acknowledged from the bounded revision history and does not enter the external-conflict flow

### Requirement: External change handling

An external change to a clean document SHALL refresh the editor. An external change while local changes are dirty or saving SHALL enter the existing explicit conflict flow and SHALL NEVER overwrite either version automatically.

#### Scenario: Clean document changed externally
- **WHEN** a document with no local changes changes on disk
- **THEN** the editor refreshes

#### Scenario: Dirty document changed externally
- **WHEN** a document changes on disk while local changes are dirty or saving
- **THEN** the explicit conflict flow starts and neither version is overwritten automatically

### Requirement: Autosave scope and failure retry

Normal file viewer Text and HEX modes SHALL retain their existing explicit-save behaviour. Leaving Documentation mode SHALL flush its pending autosave before the presentation changes and SHALL NOT turn general file editing into autosave. Autosave failure SHALL use bounded retry with visible status and user-triggered retry and SHALL NEVER run an unbounded write loop or silently drop a draft.

#### Scenario: Leaving Documentation mode
- **WHEN** a panel switches away from Documentation mode
- **THEN** the pending autosave flushes first and the new presentation retains explicit-save behaviour

#### Scenario: Repeated autosave failure
- **WHEN** autosave keeps failing
- **THEN** retry stays bounded with visible status and a user-triggered retry, and the draft is not dropped

### Requirement: Autosave follows the file session's revision

A Document editor's autosave SHALL edit and save at the panel's file session's
current draft and disk revisions, as the panel last learned them from the
server, including revisions moved by the panel's explicit save, by resolving a
conflict, by a save from another view of the same panel, or by autosaves made
before the panel was closed. A user-triggered retry SHALL write at those
current revisions, and a successful retry SHALL resume automatic saving.

#### Scenario: Reopening an autosaved document
- **WHEN** a user edits a document so it autosaves, closes its panel, opens it again and edits it
- **THEN** the new edit autosaves to disk, no conflict or failure status is shown, and the document is clean

#### Scenario: Editing after the save shortcut
- **WHEN** a user edits a document in Document view, saves it with the save shortcut, and edits it again
- **THEN** the second edit autosaves to disk with no conflict or failure status

#### Scenario: Editing after a save from Text view
- **WHEN** a user autosaves a document, switches the panel to Text view, edits and saves there, switches back to Document view and edits
- **THEN** the new edit autosaves to disk with no conflict or failure status

#### Scenario: Retry after a failed autosave
- **WHEN** an autosave fails and the user chooses Retry save once the cause is gone
- **THEN** the pending edit saves at the session's current revision and later edits autosave again without another retry

#### Scenario: A draft the panel did not record
- **WHEN** an autosave finds the server file session holding an unsaved draft this panel did not write
- **THEN** the autosave does not write over it, the panel offers Reload from disk or Keep local edits, and either choice lets autosave continue

### Requirement: Editor state preserved across saves

Autosave metadata refreshes SHALL NOT remount the rich editor: the active caret, selection, composition, and keyboard focus SHALL remain in place after a save.

#### Scenario: Save during typing
- **WHEN** an autosave completes while the user is editing
- **THEN** caret, selection, composition, and keyboard focus are unchanged

### Requirement: Live preview presentation

Markdown and MDX documents MAY display a live preview alongside or instead of the editor according to the selected responsive layout. `.mdx` imports, JSX expressions, project React components, and browser-safe dependencies SHALL execute in the isolated runtime without a trust prompt. Network connections, external assets, interactive controls, JavaScript form handlers, governed downloads, browser storage, and cookies SHALL behave according to the MDX browser-runtime contract.

#### Scenario: Rendering a project component
- **WHEN** an MDX document imports a project React component
- **THEN** it renders in the isolated runtime with normal browser networking and external assets and without a trust prompt

### Requirement: Preview navigation containment

Preview navigation and popup attempts SHALL NOT replace the document, navigate Terminay, or create an ungoverned window.

#### Scenario: Preview attempts navigation
- **WHEN** preview content attempts navigation or a popup
- **THEN** the document is not replaced, Terminay does not navigate, and no ungoverned window is created

### Requirement: Preview error containment

Compilation and runtime errors SHALL leave the editor and autosaved draft usable. Diagnostics SHALL identify the relevant source or import and SHALL offer preview restart.

#### Scenario: MDX compilation error
- **WHEN** a document fails to compile or throws at runtime
- **THEN** the editor and autosaved draft remain usable and a diagnostic identifies the source or import and offers preview restart

### Requirement: Server-owned Documentation state

The document catalog, metadata, file sessions, drafts, saves, watches, compilation inputs, and project resources SHALL be server-owned and scoped by authenticated server, project, and environment identity. Clients SHALL render the tree and editor through the application protocol and SHALL NEVER infer filesystem authority from an extension, title, rendered link, or MDX import.

#### Scenario: Client authority
- **WHEN** a client renders the tree or editor
- **THEN** it derives no filesystem authority from an extension, title, rendered link, or MDX import

#### Scenario: Local and remote parity
- **WHEN** Local Desktop or a remote web client uses Documentation
- **THEN** both use the same server-authorized catalog, file-session, watch, compilation, and resource contracts

### Requirement: Panel moves and disconnect behaviour

Panel moves SHALL preserve canonical file identity and draft state only where the environment boundary permits. Disconnect SHALL preserve a dirty server-owned draft, SHALL cancel in-flight catalog and resource transfers, and SHALL destroy or suspend client preview execution. Reconnect SHALL obtain a fresh bounded snapshot or revision-based resumption before editing or previewing.

#### Scenario: Disconnect with unsaved work
- **WHEN** a client disconnects with a dirty Documentation draft
- **THEN** the server-owned draft is preserved, in-flight catalog and resource transfers are cancelled, and client preview execution is destroyed or suspended

#### Scenario: Reconnect
- **WHEN** a client reconnects
- **THEN** it obtains a fresh bounded snapshot or revision-based resumption before editing or previewing

### Requirement: Distinguishable failure states

Missing roots, unsupported observation, rejected paths, bounded partial traversal, malformed frontmatter, catalog failure, file conflict, save failure, compilation failure, and preview crash SHALL be distinguishable states. A catalog refresh failure SHALL retain the last successful tree and SHALL clear only its own stale failure after recovery. A vanished open document SHALL retain its draft and SHALL offer recovery appropriate to the existing file viewer deletion and rename contract.

#### Scenario: Catalog refresh fails
- **WHEN** a catalog refresh fails
- **THEN** the last successful tree is retained and only that failure clears after recovery

#### Scenario: Open document deleted
- **WHEN** an open document vanishes from disk
- **THEN** its draft is retained and recovery follows the existing file viewer deletion and rename contract

### Requirement: Failure isolation

Failure in one document or preview SHALL NOT collapse the tree, close another panel, or interrupt a terminal. An unexpected rich-editor failure SHALL be contained to that Documentation panel; the panel SHALL retain its server-owned draft and SHALL offer an editor retry, and SHALL NEVER replace the application workspace with an empty renderer.

#### Scenario: Rich editor crashes
- **WHEN** the rich editor fails unexpectedly in one panel
- **THEN** the failure is contained to that panel, its server-owned draft is retained, an editor retry is offered, and the workspace is not replaced by an empty renderer

#### Scenario: One preview fails
- **WHEN** one document's preview fails
- **THEN** the tree does not collapse, other panels stay open, and terminals are uninterrupted

### Requirement: Documentation non-goals

Documentation SHALL NOT replace the general-purpose Explorer or file viewer, SHALL NOT turn normal file viewer editing into autosave, SHALL NOT execute MDX in Terminay's main renderer or reproduce arbitrary project development-server configuration, SHALL NOT treat frontmatter as application configuration or authorization, and SHALL NOT follow symlinks or imports outside the canonical project root.

#### Scenario: Frontmatter as configuration
- **WHEN** frontmatter contains configuration-like fields
- **THEN** they confer no application configuration or authorization

#### Scenario: Import outside the project root
- **WHEN** an MDX import or symlink resolves outside the canonical project root
- **THEN** it is not followed

### Requirement: Documentation follows desktop zoom

The Documentation editor SHALL follow the desktop zoom level that Zoom in, Zoom out, and Reset zoom set for terminals. Each zoom step SHALL scale rich text, source mode, and diff mode text by the same proportion it scales a default-sized terminal. The document SHALL fill its pane at every zoom level. A Documentation tab opened after the zoom level changed SHALL start at the current level. Editor toolbars SHALL keep their size.

#### Scenario: Zooming in on a document

- **WHEN** a Documentation tab is open and the user invokes Zoom in
- **THEN** the document text grows

#### Scenario: A document in a wide pane

- **WHEN** a document is open in a pane 1600 pixels wide, at the default zoom or zoomed in
- **THEN** its text area is as wide as the pane

#### Scenario: Resetting zoom

- **WHEN** the user invokes Reset zoom after zooming a document
- **THEN** the document text returns to its default size

#### Scenario: Opening a document while zoomed

- **WHEN** the user opens a document after zooming out
- **THEN** the document opens at the zoomed-out size

### Requirement: View source from a Documentation panel

The Documentation toolbar SHALL offer an accessible, keyboard-operable **View source** action. The action SHALL flush pending Documentation edits and switch the same canonical panel to the File Viewer presentation with its mode switcher, keeping the server-owned file session and draft. If the flush fails, the panel SHALL stay in the Documentation presentation and report the save failure.

#### Scenario: Viewing source
- **WHEN** a user activates View source in a Documentation panel
- **THEN** pending edits are flushed
- **AND** the same panel shows the File Viewer presentation, where Text, HEX, Diff, and (when available) Tasks can be selected

#### Scenario: Flush fails
- **WHEN** a user activates View source and flushing pending edits fails
- **THEN** the panel stays in the Documentation presentation and shows the save failure

#### Scenario: Narrow toolbar
- **WHEN** the Documentation panel is narrow
- **THEN** View source stays reachable through the toolbar's overflow with its accessible name

### Requirement: Documentation pane auto-expands on first visit

Selecting the Documentation sidebar group SHALL expand the Documentation pane the first time that group is shown for a project in an app session, and SHALL start catalog indexing if no catalog has been built yet. Once the user collapses the pane themselves, selecting the group again SHALL leave it collapsed for the rest of that app session. A later app session SHALL again expand it on first visit.

#### Scenario: First visit in a session
- **WHEN** a user selects the Documentation sidebar group for the first time in an app session and the pane's stored state is collapsed
- **THEN** the pane expands and catalog indexing starts

#### Scenario: Manual collapse within the session
- **WHEN** a user collapses the Documentation pane and later returns to the Documentation sidebar group in the same app session
- **THEN** the pane stays collapsed

#### Scenario: Next app session
- **WHEN** the app is restarted and the user selects the Documentation sidebar group
- **THEN** the pane expands again on that first visit

### Requirement: Background catalog indexing owned by the project

Catalog indexing SHALL be a background activity scoped to the project rather than to the visibility of the Documentation pane. Once started, an in-flight catalog build and its root observation subscription SHALL survive switching sidebar groups, hiding the sidebar, and collapsing the Documentation pane, and SHALL continue to completion. They SHALL be torn down only when the project, root, or server changes, or when the user stops the build.

#### Scenario: Switching sidebar group mid-index
- **WHEN** a catalog build is in flight and the user switches to another sidebar group or hides the sidebar
- **THEN** the build continues and its result is available when the pane is shown again

#### Scenario: Collapsing the pane mid-index
- **WHEN** a catalog build is in flight and the user collapses the Documentation pane
- **THEN** the build continues rather than being cancelled

#### Scenario: Project scope ends
- **WHEN** the project, root, or server changes
- **THEN** the in-flight build and the root observation subscription are cancelled

### Requirement: Indexing progress and cancellation in the pane header

While a catalog build is in flight the Documentation pane header SHALL show a progress indicator in place of the refresh control, together with an accessibly labelled stop control. Activating stop SHALL cancel the in-flight build, retain the previously loaded catalog — an empty tree when none had loaded — and restore the refresh control. The header SHALL return to the refresh control when a build completes or fails.

#### Scenario: Build in flight
- **WHEN** a catalog build is in flight
- **THEN** the pane header shows a progress indicator in place of the refresh control and an accessibly labelled stop control beside it

#### Scenario: Stopping a build
- **WHEN** a user activates the stop control during a build
- **THEN** the build is cancelled, the previously loaded catalog is retained, and the refresh control returns

#### Scenario: Build settles
- **WHEN** a catalog build completes or fails
- **THEN** the progress indicator and stop control are replaced by the refresh control

### Requirement: Changing views is not an edit and never swallows one

Changing the rich editor between its rich text, source, and diff views SHALL NOT by itself be treated as an edit: a change of views that only respells the document SHALL leave its bytes on disk unchanged and SHALL NOT put it into an unsaved state. Every edit SHALL be saved however soon after a change of views it is made. Words that reach the document because the views changed, such as text typed into an admonition's body just before switching, SHALL be saved as an edit. Whether a report of the document is an edit SHALL NOT depend on how much time has passed since a change of views.

#### Scenario: Switching views without typing

- **WHEN** a user opens a document containing an empty admonition and switches between rich text, source, and diff without typing
- **THEN** the file on disk is unchanged
- **AND** the document is not reported as having unsaved changes

#### Scenario: Typing straight after a change of views

- **WHEN** a user switches to rich text and types immediately
- **THEN** the panel reports unsaved changes and autosave writes the typed text to disk

#### Scenario: Typing into an admonition before a change of views

- **WHEN** a user types into an admonition's body and switches views without first moving focus out of the admonition
- **THEN** autosave writes the typed text to disk

### Requirement: Document view saves only loaded content

A file panel's Document view SHALL NOT present an editable surface or save, by autosave, close, or the save shortcut, until the panel's content has loaded from disk. Close and the save shortcut SHALL wait until every pending edit, including one made while an earlier save was in flight, is on disk, and SHALL write the whole draft only when the panel still has unsaved edits; with none, they SHALL write nothing.

#### Scenario: Closing before the content loads
- **WHEN** a user closes a file panel in the Document view before its content has arrived
- **THEN** the panel closes and the file on disk is unchanged

#### Scenario: Closing after the content read failed
- **WHEN** a Document view's content read fails and the user closes the panel
- **THEN** the panel closes and the file on disk is unchanged

#### Scenario: Save shortcut before the content loads
- **WHEN** a user presses the save shortcut in a Document view whose content has not loaded
- **THEN** nothing is written to the file

#### Scenario: Closing with an edit made during a save
- **WHEN** a user types while an autosave is in flight and then closes the panel
- **THEN** the close waits until the later edit is on disk before the panel closes

#### Scenario: Closing after switching in with unsaved edits
- **WHEN** a user edits a Markdown file in Text, switches to the Document view without saving, and closes the panel
- **THEN** the edits are saved before the panel closes

### Requirement: Raw HTML markup in Markdown opens and round-trips

The Document view SHALL open a Markdown document containing HTML comments, declarations, CDATA sections or processing instructions, anywhere in the document, without a parser error. Each piece of such markup SHALL appear as a read-only placeholder showing its source as inert text, and saving SHALL write it back exactly as it was read. HTML tags that MDX accepts SHALL open as rich JSX.

#### Scenario: Opening a document with an HTML comment
- **WHEN** a user opens a `.md` file containing `<!-- a comment -->` in the Document view
- **THEN** the document renders without a parser error and the comment appears as a read-only placeholder showing its text

#### Scenario: Inline, indented, nested and multi-line comments
- **WHEN** a document contains a comment inside a paragraph, list item, quote or table cell, an indented comment, or a comment that spans several lines
- **THEN** the document opens without a parser error

#### Scenario: Other markup MDX cannot parse
- **WHEN** a document contains `<!DOCTYPE html>`, a CDATA section, or a processing instruction
- **THEN** the document opens without a parser error and the markup is shown as a placeholder

#### Scenario: An unclosed comment inside a paragraph
- **WHEN** a paragraph contains, after other text, `<!--` or `<!` with no valid end
- **THEN** the document opens without a parser error and the characters are kept as text

#### Scenario: A comment straight after a tag
- **WHEN** a line starts with an HTML tag and has a comment straight after a tag, such as `<p align="center"><!-- logo -->Hello</p>`
- **THEN** the document opens without a parser error and that HTML is kept as one raw placeholder, through its closing tag

#### Scenario: Markup CommonMark rejects at the start of a line
- **WHEN** a line starts with `<!` or `<?` that is not a valid comment, declaration, CDATA section or instruction, such as `<!- note ->`
- **THEN** the document opens without a parser error and the line is kept as a raw placeholder

#### Scenario: A comment inside formatting
- **WHEN** a comment sits inside emphasis, strong text, strikethrough or an inline tag
- **THEN** saving keeps the formatting around it as it was read

#### Scenario: Markup is inert
- **WHEN** a comment contains HTML such as `<script>`
- **THEN** the placeholder shows it as text and nothing in it is rendered or run

#### Scenario: Code stays code
- **WHEN** an HTML comment appears inside a fenced code block or an inline code span
- **THEN** it remains part of the code, not a placeholder

#### Scenario: Saving keeps the markup unchanged
- **WHEN** a user edits a document that contains such markup, including a comment whose text looks like an HTML tag or an autolink, and the document is saved
- **THEN** every piece of markup is written back byte-for-byte

#### Scenario: Tags open as rich JSX
- **WHEN** a document contains HTML tags MDX accepts, such as `<details>` with `<summary>` or an inline `<kbd>`
- **THEN** they open as rich JSX

### Requirement: HTML images in Markdown open as images

The Document view SHALL open an HTML `<img>` tag in a Markdown document as an image, whether the tag is self-closing or open, has quoted or unquoted values, spans several lines, or stands alone on a line, inside a paragraph, inside formatting, or inside an HTML block. The image SHALL use the tag's `src`, `alt` and `title`, and a pixel `width` and `height`. Its `src` SHALL resolve exactly as a Markdown image's does. Other attributes SHALL NOT reach the editor's DOM.

#### Scenario: A self-closing tag with a width
- **WHEN** a user opens a `.md` file containing `<img src="docs/screenshot.png" width="400" />` in the Document view
- **THEN** the image renders 400 pixels wide, loaded from `docs/screenshot.png` relative to the document folder

#### Scenario: Open tags, unquoted values and several lines
- **WHEN** a document contains `<img src='./a.png' width=120>`, or an `<img>` tag whose attributes are on separate lines
- **THEN** the document opens without a parser error and each tag renders as an image

#### Scenario: Web, project-root and relative sources
- **WHEN** a document contains `<img src="https://example.com/badge.svg">`, `<img src="/docs/logo.png">` and `<img src="../logo.svg">`
- **THEN** the web image loads from its URL, the second resolves from the project root and the third from the document folder, as Markdown images do

#### Scenario: A tag that starts a line of text
- **WHEN** a line starts with `<img src="a.png" width=40>` and goes on with text or other tags, or such a line follows a line of text
- **THEN** the document opens without a parser error, and the image renders inside that paragraph

#### Scenario: A tag inside a paragraph, formatting or an HTML block
- **WHEN** a document contains `Made with <img src="logo.svg" height="20"> by us.`, `**bold <img src="a.png"> text**`, or a `<p align="center">` block with an `<img>` on its own line
- **THEN** each image renders in place, 20 pixels high where the tag says so

#### Scenario: Attributes the editor does not show
- **WHEN** a tag carries `class`, `style`, `align` or `onerror`
- **THEN** none of them is applied to the rendered image

#### Scenario: A tag in a line of other tags
- **WHEN** a line holds only HTML tags, one of them `<img>`, such as `<a href="x"><img src=b.svg></a>`
- **THEN** the document opens without a parser error and the image renders

#### Scenario: JSX expressions in an MDX document
- **WHEN** an `.mdx` document contains `<img src={logo} width={400} />`
- **THEN** it opens as raw markup and is saved with its expressions as written, not as an image

### Requirement: HTML images in Markdown save as written

When a document is saved, each `<img>` tag whose image the user did not change SHALL be written back exactly as it was read, with the formatting around it kept. When the user resizes or edits an image, only the attributes they changed SHALL be rewritten in its tag, with sizes in whole pixels. A tag in a line of other tags is saved as part of that JSX element, with its attribute values kept. A tag in code SHALL remain code.

#### Scenario: Saving keeps the tag as written
- **WHEN** a user edits other text in a document with `<img>` tags and the document is saved
- **THEN** the saved file holds every `<img>` tag exactly as it was read, including its attribute order, quoting, spacing and self-closing form

#### Scenario: Formatting around an inline image
- **WHEN** a document containing `**bold <img src="a.png"> text**` is saved after an edit elsewhere
- **THEN** the saved file still holds `**bold <img src="a.png"> text**`

#### Scenario: Resizing an image
- **WHEN** a user resizes an image read from `<img src='a.png' width=40 class=hero>` to 80 by 30 pixels
- **THEN** the saved tag is `<img src='a.png' width="80" class=hero height="30">`, and a resize to 80.4 by 30.6 pixels saves the same tag with `height="31"`

#### Scenario: A tag on the line after text
- **WHEN** a document containing `Intro line` followed on the next line by `<img src="a.png" width=40>` is saved after an edit elsewhere
- **THEN** the tag is saved unchanged in the same paragraph as `Intro line`, with no blank line added between them

#### Scenario: A tag in code
- **WHEN** `<img src="a.png">` appears in a fenced code block or inline code span
- **THEN** it is shown as code and saved unchanged
