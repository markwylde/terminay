## MODIFIED Requirements

### Requirement: Desktop clipboard reads need a paste gesture

Desktop SHALL answer a server UI document's terminal clipboard read only within two seconds of a paste gesture the Electron main process observed in that document's focused window. A paste gesture SHALL be the platform's paste shortcut, Edit › Paste, or the first click after the person opens a context menu the page draws in that window. A context menu Desktop draws SHALL arm none. Each gesture SHALL permit one read; a refused read SHALL reveal nothing. Copied file parts SHALL need only the token that document's own permitted upload read received.

#### Scenario: Page script reads without a paste

- **WHEN** a server UI document asks for the clipboard while the person has made no paste gesture in its window
- **THEN** the host refuses the read and returns no clipboard text, file names or image data

#### Scenario: Paste shortcut

- **WHEN** the person presses the platform's paste shortcut in a focused terminal of a Desktop window: Cmd+V, Cmd+Shift+V or Ctrl+Shift+V on macOS; Ctrl+V, Ctrl+Shift+V, Meta+V or Shift+Insert elsewhere
- **THEN** the document's clipboard read for that paste succeeds and its contents are pasted

#### Scenario: A key that is not the platform's paste

- **WHEN** the person presses Ctrl+V on macOS, or any key that is not a paste shortcut, and the document then asks for the clipboard
- **THEN** the host refuses the read

#### Scenario: Context menu Paste

- **WHEN** the person right-clicks (or Control-clicks on macOS) a Desktop terminal and chooses Paste
- **THEN** the clipboard read for that paste succeeds and its contents are pasted

#### Scenario: A menu Desktop draws

- **WHEN** the person right-clicks a text field, uses or dismisses the native context menu, and then clicks in the page
- **THEN** the click permits no clipboard read

#### Scenario: One read per gesture

- **WHEN** a document has completed the read for one paste gesture and asks again without another gesture
- **THEN** the host refuses the second read

#### Scenario: Gesture has expired

- **WHEN** a document asks for the clipboard more than two seconds after the last paste gesture in its window
- **THEN** the host refuses the read

#### Scenario: Edit menu Paste

- **WHEN** the person chooses Edit › Paste while a Desktop terminal is focused
- **THEN** the clipboard read for that paste succeeds and its contents are pasted

#### Scenario: Copied file parts after a permitted read

- **WHEN** a permitted upload read listed copied files and the document reads their parts with its token
- **THEN** the parts are returned without a further gesture

#### Scenario: Copied file parts after the document is replaced

- **WHEN** a document reloads, navigates or is replaced, and presents a copied-files token its predecessor received
- **THEN** the host refuses the file part read

#### Scenario: Window is not focused

- **WHEN** a document asks for the clipboard while its window is not focused
- **THEN** the host refuses the read, even if a paste gesture was made before the window lost focus

#### Scenario: Another window's paste

- **WHEN** the person pastes in one Desktop window and a document in another window asks for the clipboard
- **THEN** the host refuses the other document's read
