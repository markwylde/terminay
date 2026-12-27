## ADDED Requirements

### Requirement: Copying elsewhere leaves the terminal selection off the clipboard

While a terminal has selected text, a copy made from an input, a textarea or an editable element outside that terminal, from another terminal view, or while text outside it is selected, SHALL NOT put the terminal's selection on the clipboard. A copy made from the active terminal, or made from no editable element with no text selected outside the terminal, SHALL put the active terminal's selected text on the clipboard.

#### Scenario: Copy in the terminal note

- **WHEN** a terminal has selected text and the user selects text in its note and presses the copy shortcut
- **THEN** the clipboard holds the text selected in the note

#### Scenario: Copy in the Command Bar

- **WHEN** a terminal has selected text and the user selects text in the Command Bar and presses the copy shortcut
- **THEN** the clipboard holds the text selected in the Command Bar

#### Scenario: Copy of selected text outside the terminal

- **WHEN** a terminal has selected text and the user copies text selected elsewhere in the page
- **THEN** the terminal's selection is not written to the clipboard

#### Scenario: Copy with nothing else to copy

- **WHEN** a terminal has selected text and a copy is made from no editable element with no other text selected
- **THEN** the clipboard holds the terminal's selected text

#### Scenario: Copy in the terminal

- **WHEN** a terminal has selected text and has focus and the user presses the terminal copy shortcut
- **THEN** the clipboard holds the terminal's selected text
