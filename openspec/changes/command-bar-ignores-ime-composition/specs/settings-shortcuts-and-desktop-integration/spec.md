## ADDED Requirements

### Requirement: Command Bar keyboard handling respects IME composition

While an input method editor is composing text in the Command Bar, the Command Bar SHALL leave key events to the input and SHALL NOT run the highlighted command, close the bar, move the highlighted item, or pass the key on to handlers behind the bar that run after its own listener. It SHALL NOT prevent the key's default action, so the IME can commit or cancel the composition. Once composition has ended, Enter SHALL run the highlighted command and Escape SHALL close the bar.

#### Scenario: Enter commits composed text

- **WHEN** a user composing Japanese or Chinese text presses Enter in the Command Bar
- **THEN** no command runs, the Command Bar stays open, and the key's default action is not prevented
- **AND** the key does not reach a key handler behind the bar that runs after the Command Bar's listener

#### Scenario: Escape cancels composition

- **WHEN** a user presses Escape while the Command Bar's input has an active IME composition
- **THEN** the Command Bar stays open and the key's default action is not prevented
- **AND** the key does not close a layer behind the bar that runs after the Command Bar's listener

#### Scenario: Arrow keys stay with the composition

- **WHEN** a user presses ArrowUp or ArrowDown while the Command Bar's input is composing text
- **THEN** the highlighted item does not move and the Command Bar stays open
- **AND** the key's default action is not prevented
- **AND** the key does not reach a key handler behind the bar that runs after the Command Bar's listener

#### Scenario: Keys outside composition

- **WHEN** the Command Bar's input is not composing text and the user presses Enter, Escape, or an arrow key
- **THEN** Enter runs the highlighted command, Escape closes the Command Bar, and the arrows move the highlight