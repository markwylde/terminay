## ADDED Requirements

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
