## ADDED Requirements

### Requirement: New bot dialog controls

The New bot dialog SHALL draw its controls with the design system's look for the
width of the Bots page. Where the page is at least 600px wide, each choice,
including Agent, SHALL be a bordered box under its label, a control tall (32px
with a mouse, 44px with touch) and as wide and tall as the Name field, and its
list of options SHALL be as wide as the box. Narrower, each choice SHALL be a row
showing its value. The keyboard SHALL open the list, choose from it and close it
without closing the dialog.

#### Scenario: Agent in a wide window

- **WHEN** a user opens the New bot dialog in a wide window
- **THEN** Agent is a bordered box under its label, as wide and tall as Name, and its open list is as wide as the box

#### Scenario: Choosing with the keyboard

- **WHEN** a user presses Enter on Agent, moves with the arrow keys and presses Enter
- **THEN** the chosen agent is shown in the box, which has focus again

#### Scenario: Escape on the open list

- **WHEN** Agent's list is open and a user presses Escape
- **THEN** the list closes and the dialog stays

#### Scenario: Narrow window

- **WHEN** the New bot dialog is open in a window narrower than 600px
- **THEN** Agent is a row with its value and a down chevron
