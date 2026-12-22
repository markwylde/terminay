## MODIFIED Requirements

### Requirement: Confirmation starts on the safe answer
A confirmation SHALL name the thing and its loss, put the verb on its button, and place Cancel before the verb at the trailing edge. A confirmation MAY offer one further answer, which SHALL come before Cancel as a red text button; Escape and the backdrop SHALL still mean Cancel. It SHALL start focus on Cancel and keep focus inside it until dismissed.

#### Scenario: Confirmation opens from a menu
- **WHEN** a menu item opens a confirmation
- **THEN** the menu has closed, Cancel has focus, and Escape cancels it

#### Scenario: Order of the answers
- **WHEN** a confirmation is shown
- **THEN** its buttons are Cancel and then the verb, in that order, with Cancel focused

#### Scenario: A second answer
- **WHEN** a confirmation offers a second answer, such as Discard beside Save
- **THEN** its buttons are that answer, Cancel and then the verb, with Cancel focused
