## ADDED Requirements

### Requirement: Quitting resolves unsaved Settings edits before shutdown

Once the person has accepted a quit, Desktop SHALL close its native auxiliary windows before graceful shutdown begins, so a Settings window holding unsaved macro or workflow edits asks whether to discard them while the local server, its terminals, local dictation and the MCP endpoint are still running. A repeated quit while those windows are closing SHALL NOT start another pass or begin shutdown early.

#### Scenario: Discarding edits quits
- **WHEN** Settings holds unsaved edits and the person quits and chooses Discard Changes
- **THEN** Settings closes before graceful shutdown begins and Terminay quits

#### Scenario: Nothing unsaved
- **WHEN** no auxiliary window holds unsaved edits and the person quits
- **THEN** the auxiliary windows close without a question and graceful shutdown begins

#### Scenario: Quitting again while Settings is asking
- **WHEN** Settings is asking about unsaved edits during a quit and the person quits again
- **THEN** Desktop asks no second question and begins no shutdown until the first is answered

### Requirement: Keep Editing cancels the quit

When the person chooses Keep Editing for unsaved Settings edits during a quit, Desktop SHALL cancel the quit entirely: no shutdown step runs, project windows and terminals stay open, the choice made in any running-terminals question is forgotten, and a Restart to update that started the quit is cancelled. A later quit SHALL ask again and complete.

#### Scenario: Keep editing cancels the quit
- **WHEN** Settings holds unsaved macro edits and the person quits Terminay and chooses Keep Editing
- **THEN** Terminay stays open with its project windows and Settings still showing the edits
- **AND** the local server and MCP endpoint keep running, so saving the edits succeeds

#### Scenario: Keep editing after choosing to end terminals
- **WHEN** a terminal is running, the person quits choosing Quit and End Terminals, and then chooses Keep Editing in Settings
- **THEN** every terminal keeps running and the next quit asks about running terminals again

#### Scenario: Keep editing during Restart to update
- **WHEN** Settings holds unsaved edits, the person chooses Restart to update, and then chooses Keep Editing
- **THEN** Terminay stays open on its current version and Restart to update remains available

#### Scenario: Quitting again after keeping edits
- **WHEN** the person chose Keep Editing on a quit and later quits again choosing Discard Changes
- **THEN** Terminay asks again, then shuts down gracefully and quits

### Requirement: An unanswering auxiliary window cannot hold a quit

While a quit closes auxiliary windows, a window that neither closes nor asks about unsaved edits within 5 seconds, or that has not finished closing 5 seconds after the person chose Discard Changes, SHALL be closed without waiting, and the quit SHALL continue. Time the person spends answering the question SHALL NOT count.

#### Scenario: An auxiliary window does not answer
- **WHEN** the person quits and an auxiliary window has neither closed nor asked within 5 seconds
- **THEN** Desktop closes it without waiting and continues the quit

#### Scenario: The person takes time to answer
- **WHEN** Settings asks about unsaved edits during a quit and the person answers after more than 5 seconds
- **THEN** their answer decides the quit

## MODIFIED Requirements

### Requirement: Application close confirmation

Closing Terminay SHALL proceed immediately when every terminal is at its shell prompt. If any terminal in any open project has a non-shell foreground process, Desktop SHALL report the affected terminal count and ask whether to **Quit Terminay** or **Keep Running**. **Keep Running** SHALL be the default and cancel action. One accepted quit SHALL NOT ask about running terminals again; only unsaved Settings edits may still be asked about.

#### Scenario: Idle application closes

- **WHEN** every terminal is at its shell prompt, no window holds unsaved edits, and the user closes Terminay
- **THEN** the application closes without a warning

#### Scenario: Foreground work present

- **WHEN** any terminal in any open project has a non-shell foreground process and the user closes Terminay
- **THEN** Desktop reports the affected terminal count and offers **Quit Terminay** or **Keep Running**, with **Keep Running** as the default and cancel action

#### Scenario: Keep Running chosen

- **WHEN** the user dismisses the close alert or chooses **Keep Running**
- **THEN** every project and terminal keeps running

#### Scenario: Quit accepted

- **WHEN** the user chooses **Quit Terminay**
- **THEN** graceful shutdown proceeds without a second close confirmation
