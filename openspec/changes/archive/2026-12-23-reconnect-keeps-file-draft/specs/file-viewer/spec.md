## ADDED Requirements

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
