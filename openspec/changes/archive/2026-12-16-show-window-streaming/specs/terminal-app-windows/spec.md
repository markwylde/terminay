## MODIFIED Requirements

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

## ADDED Requirements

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
