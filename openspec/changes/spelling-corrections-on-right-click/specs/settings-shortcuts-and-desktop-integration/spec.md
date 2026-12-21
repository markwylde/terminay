## ADDED Requirements

### Requirement: Desktop text field menu

Opening the context menu of an editable text field in a Terminay Desktop window, project, auxiliary or pop-out, SHALL show a native context menu with Undo, Redo, Cut, Copy, Paste and Select all, each disabled while it cannot act, except that Undo and Redo SHALL always be offered in a rich text editor, which keeps its own history. Chosen actions SHALL act on that window's focused field. The native context menu SHALL NOT open where the page draws its own context menu, or on text that is not editable.

#### Scenario: Editing with the menu

- **WHEN** a person right-clicks a text field with no misspelled word under the pointer
- **THEN** the menu shows the edit actions only, and choosing one acts on that field

#### Scenario: Actions that cannot act

- **WHEN** a person right-clicks an empty text field
- **THEN** Undo, Redo, Cut and Copy are disabled

#### Scenario: A password field

- **WHEN** a person right-clicks a password field that has a selection
- **THEN** Cut and Copy are disabled

#### Scenario: A rich text editor

- **WHEN** a person right-clicks in the documentation editor
- **THEN** Undo and Redo are enabled and act on the editor's own history

#### Scenario: The page is replaced

- **WHEN** the page reloads or the window switches server while the menu is open
- **THEN** the menu closes and none of its items act on the new page

#### Scenario: An auxiliary window

- **WHEN** a person right-clicks a text field in the Settings window
- **THEN** the same menu opens

#### Scenario: Opened from the keyboard

- **WHEN** a person opens a text field's context menu with the keyboard
- **THEN** it opens at the field, inside the window, and not at the pointer

#### Scenario: The page draws its own menu

- **WHEN** a person right-clicks a terminal
- **THEN** only the terminal's own context menu opens

#### Scenario: Text that is not editable

- **WHEN** a person right-clicks text outside a text field
- **THEN** no native context menu opens

### Requirement: Desktop spelling corrections

On a word the spell checker marks as misspelled, the Desktop text field menu SHALL start with the spell checker's suggestions, or a disabled "No suggestions" when there are none, followed by Add to dictionary. Choosing a suggestion SHALL replace that word and leave the rest of the text unchanged. Add to dictionary SHALL stop the word being marked in that window and SHALL be remembered. Desktop SHALL NOT give the page the suggestions or a way to change the dictionary.

#### Scenario: Correcting a misspelled word

- **WHEN** a person right-clicks an underlined word in a text field, such as the message box of a bot's chat, and chooses a suggestion
- **THEN** the suggestion replaces the word and the rest of the text is unchanged

#### Scenario: No suggestions

- **WHEN** a person right-clicks an underlined word the spell checker has no suggestion for
- **THEN** the menu starts with a disabled "No suggestions" and still offers Add to dictionary and the edit actions

#### Scenario: Adding a word to the dictionary

- **WHEN** a person right-clicks an underlined word and chooses Add to dictionary
- **THEN** the word is no longer marked, and right-clicking it shows only the edit actions

#### Scenario: A field that is not spell checked

- **WHEN** a person right-clicks a word in a field that turns spell checking off
- **THEN** the menu shows the edit actions only
