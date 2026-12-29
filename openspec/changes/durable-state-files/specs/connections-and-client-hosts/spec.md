## MODIFIED Requirements

### Requirement: Startup failure recovery

If workspace persistence cannot be read, validated, or first-run committed, Desktop SHALL stop any in-flight loading navigation and replace the loader with a host-owned recovery document rather than leaving Chromium pending or the window unpainted. If the renderer cannot bootstrap, it SHALL replace the loading state with a visible reload action.

The initial workspace SHALL explain entry loads pending after ten seconds and offer keyboard-accessible reload if entry loading fails.

When startup is stopped because a state file is corrupt and no valid previous copy exists, the recovery document SHALL name which state is affected in plain words, without file paths, and SHALL offer two actions: start that state fresh, and retry. Starting fresh SHALL keep the corrupt file aside, begin that state empty, and continue startup. Retry SHALL change nothing on disk. Desktop SHALL NOT start fresh without the user choosing it. When startup restored an earlier save instead, the restored workspace SHALL open and show a notice saying an earlier save was restored.

#### Scenario: Unreadable persistence shows recovery

- **WHEN** workspace persistence cannot be read or validated
- **THEN** in-flight loading navigation stops and a host-owned recovery document is shown

#### Scenario: Failed bootstrap offers reload

- **WHEN** the renderer cannot bootstrap
- **THEN** the loading state is replaced with a visible reload action

#### Scenario: The workspace entry fails to load under the bundle policy

- **WHEN** the workspace entry module fails to load with the bundle's script policy active
- **THEN** the initial document replaces the dots with an announced explanation and a keyboard-accessible **Reload** button with visible focus
- **AND** the recovery view is no longer busy and fits the viewport

#### Scenario: Browser entry succeeds on reload

- **WHEN** the issue preventing the entry module from loading clears and the user activates **Reload**
- **THEN** the current workspace document reloads within its existing window or frame and opens the workspace

#### Scenario: Slow browser entry finishes loading

- **WHEN** the entry module request is still pending at ten seconds
- **THEN** the page keeps the loading indicator and explains that it is waiting for the workspace to load
- **AND** the progress message clears when the entry module loads and the workspace opens

#### Scenario: A delayed entry request fails

- **WHEN** the entry module fails after the progress message appears
- **THEN** the document clears that message and shows the same recovery view

#### Scenario: Reload encounters a persistent failure

- **WHEN** the user reloads while the entry module remains unavailable
- **THEN** the workspace displays the recovery view again

#### Scenario: User starts fresh

- **WHEN** the workspace file and its previous copy are both corrupt, and the user chooses to start fresh on the recovery document
- **THEN** both files are kept aside, the workspace opens empty, and startup completes

#### Scenario: Retry leaves files alone

- **WHEN** the user chooses Retry on that recovery document
- **THEN** no state file is moved, reset, or rewritten, and the same check runs again

#### Scenario: Earlier save restored

- **WHEN** startup restored the workspace from its previous copy
- **THEN** the workspace opens and a notice says an earlier save was restored
