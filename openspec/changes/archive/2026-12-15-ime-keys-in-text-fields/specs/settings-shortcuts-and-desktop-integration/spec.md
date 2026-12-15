## ADDED Requirements

### Requirement: Text fields leave Enter and Escape to IME composition

While an input method editor is composing text in the automation editor, a bot's trigger editor, message editor, bookmark dialog, New bot dialog or thread reply, the project start chooser's search, the Compact Switcher's folder picker, or a design system search field, that field SHALL leave Enter, Escape and the arrow keys to the input method. It SHALL NOT act on them or prevent their default action. Once the composition has ended, each key SHALL act as it does without one.

#### Scenario: Enter commits a candidate in a form that saves on Enter

- **WHEN** a user composing Japanese text in the automation editor's or the bot trigger editor's Name field presses Enter to commit the candidate
- **THEN** nothing is saved, the editor stays open with the text in the field, and the key's default action is not prevented

#### Scenario: Enter commits a candidate in a search that opens on Enter

- **WHEN** a user composing text in the project start chooser's recent-folder search presses Enter
- **THEN** no recent folder is opened and the key's default action is not prevented

#### Scenario: The folder picker leaves Enter, Escape and the arrows to the composition

- **WHEN** a user composing text in the Compact Switcher's folder picker filter presses Enter, Escape, ArrowDown or ArrowUp
- **THEN** no folder is chosen, the highlighted folder does not move, and the picker stays open

#### Scenario: Escape cancels a conversion without closing or clearing

- **WHEN** a user presses Escape to cancel a conversion while composing in the Bot Chat message editor, the bookmark dialog, the New bot dialog, a bot thread's reply field, the bot trigger editor, or a design system search field
- **THEN** the editor, dialog, thread or search stays open with the text typed so far, and nothing behind it closes

#### Scenario: Either composition signal is enough

- **WHEN** a composing key reaches one of these fields with only the standard composing flag, or with only the legacy composition key code
- **THEN** the field treats it as part of the composition and does not act on it

#### Scenario: Keys outside composition

- **WHEN** no composition is in progress and the user presses Enter, Escape or an arrow key in one of these fields
- **THEN** Enter saves, opens or chooses, Escape closes, clears or discards, and the arrows move focus or the highlight, as before
