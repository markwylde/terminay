## ADDED Requirements

### Requirement: Desktop clipboard images are private

Desktop SHALL keep the images it converts from a local paste in a clipboard directory inside its own data directory, never in the system temporary directory. Desktop SHALL refuse to write if that directory is a symbolic link or not a directory. On POSIX hosts Desktop SHALL also create the directory with mode `0700`, SHALL refuse it if it grants group or other access, if the data directory holding it is group- or other-writable, or if either belongs to another account, and SHALL create each image with mode `0600`. Each image SHALL be created as a new file, never written through an existing name.

#### Scenario: A pasted image is readable only by its owner

- **WHEN** a Desktop user on Linux or macOS pastes an image-only clipboard into a Local terminal
- **THEN** the PNG is written inside Desktop's data directory, not the system temporary directory
- **AND** the PNG's mode is `0600` and its directory's mode is `0700`

#### Scenario: A clipboard directory another account can reach is refused

- **WHEN** Desktop's clipboard directory exists but grants group or other access, or belongs to another account
- **THEN** Desktop writes no image and inserts no path

#### Scenario: A linked clipboard directory is refused

- **WHEN** Desktop's clipboard directory is a symbolic link
- **THEN** Desktop writes no image through it and inserts no path

### Requirement: Desktop clipboard images are deleted after a day

Desktop SHALL delete clipboard images in its clipboard directory that were last modified more than 24 hours ago, when it starts and before it writes a new one. The sweep SHALL delete only regular files named as Desktop names clipboard images, SHALL NOT follow symbolic links, SHALL NOT create the directory, and SHALL delete nothing from a directory it would refuse to write into. A sweep that fails SHALL NOT prevent the paste.

#### Scenario: Old clipboard images are deleted

- **WHEN** Desktop starts, or writes a new clipboard image, and an earlier clipboard image was last modified more than 24 hours ago
- **THEN** the earlier image is deleted
- **AND** clipboard images from the last 24 hours, and files Desktop did not name, are kept

#### Scenario: A link in the clipboard directory is not followed

- **WHEN** the clipboard directory holds a symbolic link named like a clipboard image
- **THEN** the sweep does not delete or follow it

#### Scenario: An unsafe or missing clipboard directory is left alone

- **WHEN** Desktop starts and its clipboard directory is missing or is one it would refuse to write into
- **THEN** the sweep deletes nothing, creates nothing, and does not fail

## MODIFIED Requirements

### Requirement: Desktop clipboard preference order

On Desktop, a user-initiated paste into a terminal whose server is this machine's own Local server SHALL prefer copied file paths, then text, then convert an image-only clipboard item into a PNG in Terminay's temporary clipboard directory and insert its shell-escaped path. Clipboard images and their temporary paths SHALL be read and created only by Electron.

On Desktop, a user-initiated paste into a terminal whose server is not Local SHALL NOT insert a path from this machine. It SHALL prefer copied files, copying each to the terminal's server exactly as a dropped file is copied, with the same progress indicator and Stop control, and inserting the shell-escaped server paths once every file has arrived; then text, pasted as text; then an image-only clipboard, materialised on the server into the server-owned clipboard directory with its shell-escaped server path inserted. Electron SHALL read the copied files and SHALL give the renderer only their names, sizes and bounded parts of their contents, never their local paths. A copied folder, or a server that cannot receive files, SHALL produce a visible failure message and insert nothing.

A browser client SHALL paste non-empty clipboard text as text, and SHALL materialise an image-only clipboard on the server into a server-owned clipboard directory and insert its shell-escaped path.

#### Scenario: Image-only clipboard on Desktop

- **WHEN** a Desktop user pastes with only an image on the clipboard into a terminal whose server is Local
- **THEN** Electron writes a PNG into Desktop's private clipboard directory and inserts its shell-escaped path

#### Scenario: Copied file pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes a copied file into a terminal whose server is remote
- **THEN** the file is uploaded into a per-drop folder under the server's `terminay-drops` scratch directory, keeping its name
- **AND** the shell-escaped server path is inserted once the file has arrived
- **AND** the Desktop machine's native path is not inserted

#### Scenario: Image-only clipboard pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes with only an image on the clipboard into a terminal whose server is remote
- **THEN** the image is written under the server-owned clipboard directory and its shell-escaped server path is inserted

#### Scenario: Copied folder pasted into a remote terminal on Desktop

- **WHEN** a Desktop user pastes a copied folder into a terminal whose server is remote
- **THEN** a failure message is shown and nothing is inserted

#### Scenario: Browser paste

- **WHEN** a browser client pastes into a terminal
- **THEN** non-empty clipboard text is pasted as text
- **AND** an image-only clipboard is written under the server-owned clipboard directory and its shell-escaped path is inserted
