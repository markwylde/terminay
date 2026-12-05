## ADDED Requirements

### Requirement: A choice in a dialog opens over the dialog
A choice inside a dialog SHALL open its options as every choice does, drawn over the dialog: joined to its box from 600px of window, a titled sheet with Close under 600px. Opening, using or closing the options SHALL NOT change the dialog's size or position.

#### Scenario: A choice in a dialog opens over it
- **WHEN** a dialog in a window at least 600px wide holds a choice and the user opens it
- **THEN** the options open joined to the choice's box, drawn over the dialog and outside its box
- **AND** the dialog's size and position are exactly what they were before the choice opened

#### Scenario: A choice in a dialog on a phone
- **WHEN** a dialog in a window narrower than 600px holds a choice and the user opens it
- **THEN** the options open as a titled sheet with Close over the dialog, and the dialog's size and position do not change

#### Scenario: Assistive technology reads the options
- **WHEN** a choice's options are open over a modal dialog
- **THEN** the options are in the accessibility tree as a listbox of options named after the choice

### Requirement: A popup opened from a dialog stacks on it
A popup opened from inside a dialog SHALL stack on the dialog rather than close it, and while it is open focus in it counts as focus inside the dialog. Escape, Close, Tab, a press outside the popup, or picking an option SHALL close only the popup, leave the dialog open, and return focus to the control that opened it. A press outside the popup SHALL NOT also reach what is under it.

#### Scenario: Closing a choice in a dialog leaves the dialog
- **WHEN** a choice's options are open over a dialog and the user presses Escape or Tab, or picks an option
- **THEN** the options close, the dialog is still open and unmoved, and focus is on the choice's box

#### Scenario: A press outside the options does not answer the dialog
- **WHEN** a choice's options are open over a dialog and the user presses on the dialog's confirming button
- **THEN** only the options close, the dialog is still open, and its action has not run
