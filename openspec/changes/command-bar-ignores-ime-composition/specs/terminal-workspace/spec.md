## ADDED Requirements

### Requirement: Command Bar keyboard handling respects IME composition

The Command Bar SHALL leave key events to the focused input while an input method editor is composing text. Such an event SHALL NOT select a command, close the Command Bar, move the highlighted item, consume the event, or stop it reaching the input, whichever key carries it and whichever composition signal reports it. Once composition has ended, Enter SHALL run the highlighted command and Escape SHALL close the Command Bar.

#### Scenario: Enter commits composed text

- **WHEN** a user composing Japanese or Chinese text presses Enter to commit the composition in the Command Bar
- **THEN** the composition is committed into the input and no command runs
- **AND** the Command Bar stays open with the committed text

#### Scenario: Escape cancels composition

- **WHEN** a user presses Escape while the Command Bar's input has an active IME composition
- **THEN** the composition is cancelled and the Command Bar stays open

#### Scenario: Keys outside composition

- **WHEN** the Command Bar's input is not composing text and the user presses Enter or Escape
- **THEN** Enter runs the highlighted command and Escape closes the Command Bar