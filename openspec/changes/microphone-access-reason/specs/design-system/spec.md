## ADDED Requirements

### Requirement: A choice that cannot be used keeps its reason readable
A shared choice SHALL be able to be off for a stated reason. Its label and box SHALL then be dimmed and it SHALL NOT open. The reason SHALL take the place of its help, at the contrast help has, and SHALL describe the choice to assistive technology. It SHALL NOT be drawn or announced as an error: no error colour, error border, invalid state or alert.

#### Scenario: Off for a reason
- **WHEN** a choice is off for a reason in a card, in a wide or a phone pane, in the light or the dark palette
- **THEN** its label and box are dimmed, its reason has the colour of help, and its box has the border of a choice that is not invalid
- **AND** pressing it opens nothing

#### Scenario: Off for a reason while an error is also given
- **WHEN** a choice is given both a reason it is off and an error
- **THEN** it shows the reason and is not marked invalid

#### Scenario: Off for a moment
- **WHEN** a choice is off with no reason given
- **THEN** it is dimmed, does not open and keeps its help

#### Scenario: Turned off while open
- **WHEN** a choice becomes off while its options are showing
- **THEN** they close

#### Scenario: A choice that can be used and has an error
- **WHEN** a choice that is not off is given an error
- **THEN** it keeps the error colour, the error border, the invalid state and the alert

### Requirement: A field's note can hold the action that goes with it
The note under a shared field or choice SHALL be able to hold one action beside its words. The action SHALL stay usable while the choice is off, SHALL wrap under the words when they do not share a line, and SHALL NOT be part of the control's spoken description.

#### Scenario: An action beside the help of a field
- **WHEN** a field or a choice that can be used has help and an action
- **THEN** the action is in the note with the help

#### Scenario: A narrow pane
- **WHEN** a note's words and its action do not fit on one line
- **THEN** the action goes under the words, on their left edge, and nothing scrolls sideways

#### Scenario: The action is working
- **WHEN** the action's work is running and it is pressed again
- **THEN** it keeps its label and does not run twice

#### Scenario: The fix beside the reason
- **WHEN** the note of a choice that is off holds an action
- **THEN** the action is in the same note as the reason, can be pressed and reached from the keyboard, and is not part of the choice's spoken description
