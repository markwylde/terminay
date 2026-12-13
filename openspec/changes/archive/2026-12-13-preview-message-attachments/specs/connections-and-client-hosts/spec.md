## MODIFIED Requirements

### Requirement: Bounded host bridge surface

The bridge surface SHALL be limited to semantic window and view focus, route presentation and close, menu commands, clipboard write, approved file selection, credential-free HTTP and HTTPS external links, host-issued saved-file tokens for revealing, opening and releasing a file the renderer just saved, update status, notifications, a versioned `connections` capability, and explicitly declared OS integration. The `connections` capability SHALL list connection profiles with status, open a connection and return an opaque byte endpoint, close a connection, and let the renderer subscribe to connection status, and SHALL expose no credential, signaling state, or raw transport handle. The bridge SHALL never expose `BrowserWindow`, arbitrary paths, raw transport handles, generic IPC, or server application commands. Server-bundled renderers SHALL receive a `TerminayClient` byte endpoint per connection and a capability provider rather than Electron APIs. Its bridge SHALL contain no terminal data, pairing secrets, device keys, arbitrary filesystem paths, or generic Electron IPC.

#### Scenario: Bridge exposes no Electron internals

- **WHEN** a server-bundled renderer inspects its injected context
- **THEN** it finds byte endpoints and a capability provider, and no `BrowserWindow`, raw transport handle, generic IPC, or arbitrary path

#### Scenario: Malicious bundle gains nothing

- **WHEN** a malicious or compromised server bundle exercises the host bridge
- **THEN** it cannot obtain Electron Node access or another session origin's credentials

#### Scenario: Opening a connection through the capability

- **WHEN** the renderer asks the `connections` capability to open a remembered profile
- **THEN** it receives an opaque byte endpoint and no credential, signaling state, or raw transport handle

### Requirement: Host-mediated file saves

Desktop SHALL let a server-bundled renderer save bytes to the local filesystem only through a host save under the `osIntegration` capability, never through a browser-initiated download. The renderer SHALL supply a suggested file name, never a path; the user SHALL choose the destination in a native save dialog that confirms replacing an existing file; and the renderer SHALL receive an opaque token or a cancellation, never the destination. Bytes SHALL arrive in chunks of at most 1 MiB, one write at a time per save, into a temporary file beside the destination that is moved into place only when the renderer finishes the save. Every host save error returned to the renderer SHALL be generic and SHALL contain no path. When the renderer finishes a save and asks to keep it, the host SHALL answer with a saved-file token as Saved-file tokens states, and otherwise SHALL issue none.

#### Scenario: Saved whole

- **WHEN** a renderer opens a host save, the user picks a destination, and the renderer writes its chunks and finishes
- **THEN** the destination holds exactly those bytes, and the renderer is told only that the save completed and, when it asked to keep the save, an opaque saved-file token

#### Scenario: Cancelled dialog

- **WHEN** the user cancels the save dialog
- **THEN** the renderer is told the save was cancelled and nothing is written

#### Scenario: Replacing a file

- **WHEN** the user confirms replacing an existing file and the save completes
- **THEN** the file holds the new bytes

#### Scenario: Oversized chunk

- **WHEN** a renderer sends a chunk whose decoded size is larger than 1 MiB
- **THEN** the host refuses the action before writing anything

#### Scenario: Write fails

- **WHEN** a write or the final move fails
- **THEN** the renderer receives an error that names no path, the save ends, no temporary file is left, and an existing destination keeps its original contents

## ADDED Requirements

### Requirement: Saved-file tokens

A saved-file token SHALL be opaque and random, SHALL name one destination the host chose for one committed save, and SHALL belong to the server UI document that saved it. The host SHALL hold at most 20 per document, dropping the oldest, and SHALL release them on an explicit release, when the document reloads, switches server, crashes or closes, and when the application quits. They SHALL never be persisted.

#### Scenario: The renderer never sees the path

- **WHEN** a save the renderer asked to keep commits
- **THEN** the renderer receives only an opaque token, and later reveal and open requests carry only that token

#### Scenario: A save not kept issues no token

- **WHEN** a save commits without the renderer asking to keep it
- **THEN** no token is issued and no kept token is dropped

#### Scenario: Another document's token

- **WHEN** a document names a token issued to another document
- **THEN** the host refuses it

#### Scenario: A token past the bound

- **WHEN** a document keeps a 21st save
- **THEN** the oldest token is released and a request naming it is refused

### Requirement: Saved-file reveal and open

Desktop SHALL offer three closed actions under `osIntegration` that each take only a saved-file token: reveal, open and release. Reveal SHALL show the file, selected, in the operating system's file manager. Open SHALL open the file with the operating system's default application for it, and SHALL do so only when the saved file's own name ends in `.html`, `.htm`, `.xhtml`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`, `.md` or `.markdown`, case ignored. Before acting, the host SHALL require that the destination is still a regular file. An unknown token, a missing file, a refused type, or a failed launch SHALL each give a generic refusal that names no path.

#### Scenario: Reveal a saved file

- **WHEN** a renderer asks to reveal a token for a file it saved to Downloads
- **THEN** the file manager shows Downloads with that file selected

#### Scenario: Open refuses an unsafe type

- **WHEN** the user renamed a saved `page.html` to `page.command` in the save dialog and the renderer asks to open its token
- **THEN** the host refuses and launches nothing

#### Scenario: The saved file was moved

- **WHEN** the saved file has been moved away and the renderer asks to reveal or open its token
- **THEN** the host refuses with a generic answer and nothing is revealed or launched
