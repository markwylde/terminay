## ADDED Requirements

### Requirement: A press beside an open bot chat composer clicks what it started on

When a pointer press outside an open, empty bot chat message box or thread reply box takes focus from it, the box SHALL keep its size until that press ends, by release, by cancellation, or by the window losing focus, and SHALL then fold. Nothing above the box SHALL move under the pointer while the press is held, so the press clicks the control it started on. Focus leaving the box by keyboard SHALL fold it at once.

#### Scenario: A held press on a reply bar opens the thread

- **WHEN** the message box is open and empty, and the user presses a thread's reply bar above it and holds the press for a moment before releasing
- **THEN** nothing in the transcript moves while the press is held, the thread opens, and the message box then folds

#### Scenario: A thread's reply box holds still under a press

- **WHEN** a thread's reply box is open and empty, and the user presses and holds on a reply just above it
- **THEN** the reply does not move while the press is held, and the reply box folds once it is released

#### Scenario: A cancelled press still folds the box

- **WHEN** the message box is open and empty, the user presses elsewhere in the chat, and the press is cancelled instead of released
- **THEN** the message box folds once the press is cancelled

#### Scenario: Keyboard focus leaving folds at once

- **WHEN** the message box is open and empty and the user moves focus out of it with Tab
- **THEN** the message box folds without waiting for any pointer
