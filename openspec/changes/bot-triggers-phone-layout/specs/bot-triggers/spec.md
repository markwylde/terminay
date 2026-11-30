## ADDED Requirements

### Requirement: Narrow Triggers page layout

When the Triggers page's content is 520px wide or narrower, the trigger list SHALL show each trigger as a card in place of a table row. Cards SHALL share one column alignment whatever their content. No content or control SHALL extend past, or be clipped by, the edge of the list, and the page SHALL NOT scroll horizontally. Names, conditions, problems and reasons SHALL wrap, with a last firing's reason limited to three lines.

#### Scenario: Every control is reachable on a phone

- **WHEN** a user opens the Triggers page of a bot with several triggers in a 390px wide window
- **THEN** each trigger's enable control, Run now, Sessions and delete are fully inside the list, and the page does not scroll horizontally

#### Scenario: Long reason

- **WHEN** a trigger's last firing was skipped with a reason longer than its card is wide
- **THEN** the reason wraps within the card, up to three lines, and the card's other content stays aligned with the other cards

#### Scenario: Confirming a delete

- **WHEN** a user chooses delete on a card
- **THEN** the confirm and cancel controls are fully inside the list

#### Scenario: Narrow pane in a wide window

- **WHEN** a bot tab is in a pane that leaves the Triggers page 500px wide, in a wide window
- **THEN** the triggers are shown as cards

### Requirement: Trigger card content

A trigger card SHALL show, in order: the trigger's source, name and condition; its status, with the enable control at the trailing edge; its last firing, last check and next firing, each with a visible label; and its Run now, Sessions and delete controls in one row. Last check and next firing SHALL be shown when they have a value. Keyboard focus SHALL move through a card's controls in that order. The enable control, Run now, Sessions, delete and the delete confirmation SHALL each have a pointer target at least 36px high.

#### Scenario: Labelled times

- **WHEN** a trigger with a next firing has fired before and has not been checked
- **THEN** its card labels the last firing Last fired and the next firing Next, and shows no Last checked line

#### Scenario: Paused trigger

- **WHEN** a trigger waiting for the user has paused its firings
- **THEN** its card shows Needs you with the reason, action and Resume, and its Next line shows Paused

#### Scenario: Missed firings

- **WHEN** a trigger has missed firings
- **THEN** its card shows them with Dismiss, fully inside the list

#### Scenario: Pressing near the switch

- **WHEN** a user presses within the enable control's target but outside the drawn switch
- **THEN** the trigger is enabled or disabled, and the editor does not open

### Requirement: Narrow Coming up list

When the Triggers page's content is 520px wide or narrower, Coming up SHALL show its heading above its list, with each firing on one line: its time, then its trigger's name, truncated if it does not fit.

#### Scenario: Coming up on a phone

- **WHEN** firings are coming up and one trigger's name is wider than the page
- **THEN** the heading is above the list, and that firing stays on one line with its name truncated

## MODIFIED Requirements

### Requirement: Trigger table and editor sheet

The Triggers tab SHALL list a bot's triggers in a table, or as cards on a narrow page. Each row or card SHALL show the trigger's source, name and plain-words condition, its status, when it was last checked, its last firing, its next firing, an enable control, Run now, Sessions, and delete. Activating a row or card SHALL open the trigger editor as a sheet over the table. The sheet for a saved trigger SHALL also offer Sessions. Sessions SHALL open the bot's Sessions tab filtered to the sessions that trigger started, as specified by terminay-bots. Closing the sheet SHALL keep an unsaved draft for when the same trigger, or a new trigger, is opened again.

#### Scenario: A trigger that checks without firing

- **WHEN** a command trigger fires when its output starts matching, and its output keeps matching
- **THEN** its row shows a recent last check while its last firing stays at the moment it started matching

#### Scenario: Reopening a draft

- **WHEN** a user closes the sheet with unsaved changes to a new trigger and then chooses New trigger
- **THEN** the sheet opens with those changes

#### Scenario: Showing a trigger's sessions

- **WHEN** a user chooses Sessions on the row of a trigger that has fired twice and been run once with Run now
- **THEN** the Sessions tab opens listing those three sessions, with a filter control naming the trigger

#### Scenario: Sessions from the editor sheet

- **WHEN** a user chooses Sessions in the sheet of a saved trigger
- **THEN** the Sessions tab opens filtered to that trigger

#### Scenario: Triggers with the same name

- **WHEN** two triggers share a name and a user chooses Sessions on one of them
- **THEN** only the sessions of the chosen trigger are listed

#### Scenario: A new trigger has no Sessions action

- **WHEN** the sheet is open for a trigger that has not been saved
- **THEN** the sheet does not offer Sessions
