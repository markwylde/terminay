## ADDED Requirements

### Requirement: End-to-end tests share a running app

Desktop end-to-end tests that need nothing from the app's launch SHALL take a running app from an earlier test in the same worker instead of starting one. Between two tests the app SHALL be put back to what a first launch shows: its projects closed through the command a window sends, one project with one terminal, first-launch settings, empty browser storage and clipboard, the real native dialogs, and one window with a new document. An app that cannot be shown to be back in that state SHALL be closed and the next test SHALL start another. The operation that puts an app back SHALL exist only under the test environment switch.

#### Scenario: A test follows one that passed

- **WHEN** a sharing test starts after another has passed in its worker
- **THEN** it runs in the same app process and finds none of the earlier test's projects, terminals, storage, dialogs or windows

#### Scenario: A test follows one that failed

- **WHEN** a sharing test fails
- **THEN** its diagnostics are kept, its app is closed and the next test starts another

#### Scenario: A test leaves saved state that is not put back

- **WHEN** the app's data directory holds saved state that differs from the state it started with
- **THEN** the app is closed, and the log says what had changed

#### Scenario: A test needs its own app

- **WHEN** a test is tagged as needing its own app, or its spec is not listed as sharing
- **THEN** it starts an app that no other test uses, and no shared app runs beside it in that worker
