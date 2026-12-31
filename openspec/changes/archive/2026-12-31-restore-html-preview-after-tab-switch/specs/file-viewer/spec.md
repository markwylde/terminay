## MODIFIED Requirements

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
