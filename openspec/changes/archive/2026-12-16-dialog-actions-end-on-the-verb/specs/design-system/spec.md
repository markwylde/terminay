## ADDED Requirements

### Requirement: A dialog's buttons end on its verb
A dialog is a content-sized overlay with a backdrop that holds focus until it is answered or dismissed. Its buttons SHALL sit together at the trailing edge of the dialog's content, at every width. The action SHALL be the last button: the dialog's primary or filled danger button, the one the dialog exists to offer. The way back (such as Cancel, Later or Deny) SHALL come immediately before it. Any other buttons SHALL come before the way back, in the order they had. A dialog with a single button SHALL put it at the trailing edge. A dialog's buttons SHALL keep their own width, and when they do not fit on one line they SHALL wrap onto further lines that also end at the trailing edge, with the action still last. A page, form, card, row or banner that is not a dialog, and a strip docked inside a pane with no backdrop, SHALL keep its primary button first, on the ruler.

#### Scenario: A confirmation in a wide window
- **WHEN** a confirmation opens in a window at least 600px wide
- **THEN** Cancel sits immediately before the verb, the verb is the last button, and the verb's trailing edge lines up with the trailing edge of the dialog's content box

#### Scenario: A confirmation on a phone
- **WHEN** a confirmation opens as a sheet in a window under 600px wide
- **THEN** Cancel comes first, the verb comes last, and the pair sits at the sheet's trailing edge

#### Scenario: A product dialog with its own form
- **WHEN** a product dialog asks for input and offers Cancel and a primary action
- **THEN** Cancel comes first and the primary action is the last button, at the trailing edge

#### Scenario: A dialog with three buttons
- **WHEN** the update dialog offers Restart to update, Later and Open release page
- **THEN** they read Open release page, Later, Restart to update, at the trailing edge

#### Scenario: Long labels on a phone
- **WHEN** a dialog's buttons are too wide for one line of a 390px sheet
- **THEN** they wrap, every line ends at the sheet's trailing content edge, and the action is still the last button

#### Scenario: A notice with one button
- **WHEN** the missed runs notice opens with only Dismiss
- **THEN** Dismiss sits at the trailing edge

#### Scenario: A strip with no backdrop
- **WHEN** an app window shows its send strip with Don't send and Send
- **THEN** the strip is not a dialog and its buttons keep their page order

#### Scenario: A form on a page
- **WHEN** a form on a page offers Save and Cancel
- **THEN** Save comes first and starts on the ruler

## MODIFIED Requirements

### Requirement: Confirmation starts on the safe answer
A confirmation SHALL name the thing and its loss, put the verb on its button, and place Cancel before the verb at the trailing edge. It SHALL start focus on Cancel and keep focus inside it until dismissed.

#### Scenario: Confirmation opens from a menu
- **WHEN** a menu item opens a confirmation
- **THEN** the menu has closed, Cancel has focus, and Escape cancels it

#### Scenario: Order of the answers
- **WHEN** a confirmation is shown
- **THEN** its buttons are Cancel and then the verb, in that order, with Cancel focused

### Requirement: Product confirmations use the shared dialog
A product screen SHALL ask before a destructive or irreversible action only through the shared confirmation, and SHALL NOT open a browser dialog. The title SHALL name the thing, the body SHALL say what is lost or what happens, and the confirming button SHALL carry the action's verb. A failure SHALL be reported where the screen reports errors, not as a dialog.

#### Scenario: Deleting a file
- **WHEN** the user deletes `build.log` from the file explorer
- **THEN** a dialog titled "Delete build.log?" opens with focus on Cancel and a "Delete" button after it

#### Scenario: Closing a busy terminal
- **WHEN** the user closes a terminal with a running process
- **THEN** a dialog titled "Close this terminal?" says the process ends, with Cancel and then a red "Close" button at its trailing edge

#### Scenario: Declining
- **WHEN** the user presses Cancel or Escape
- **THEN** nothing is deleted or closed and focus returns to where it was
