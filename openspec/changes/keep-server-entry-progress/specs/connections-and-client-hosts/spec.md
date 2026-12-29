## MODIFIED Requirements

### Requirement: Startup failure recovery

If workspace persistence cannot be read, validated, or first-run committed, Desktop SHALL stop any in-flight loading navigation and replace the loader with a host-owned recovery document rather than leaving Chromium pending or the window unpainted. If the renderer cannot bootstrap, it SHALL replace the loading state with a visible reload action.

The initial workspace SHALL explain entry loads pending after ten seconds and offer keyboard-accessible reload if entry loading fails.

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

#### Scenario: Loading status markup arrives after the progress deadline

- **WHEN** the entry is pending at ten seconds and the initial loading status element has yet to be parsed
- **THEN** the document explains that it is waiting for the workspace as soon as the status element exists, while the entry is still pending

#### Scenario: A delayed entry request fails

- **WHEN** the entry module fails after the progress message appears
- **THEN** the document clears that message and shows the same recovery view

#### Scenario: Reload encounters a persistent failure

- **WHEN** the user reloads while the entry module remains unavailable
- **THEN** the workspace displays the recovery view again
