## ADDED Requirements

### Requirement: Narrow Triggers page layout

When the Triggers page's content is 520px wide or narrower, each trigger SHALL be a closed card in place of a table row. A closed card SHALL show only the trigger's name on at most two lines, its condition and next firing on one truncated line, its enable control, and a control that opens its details. Nothing SHALL extend past, or be clipped by, the edge of the list, and the page SHALL NOT scroll horizontally. The page SHALL omit its introduction, and New trigger SHALL share the heading's line.

#### Scenario: A quiet list

- **WHEN** a user opens the Triggers page of a bot with three healthy triggers in a 390px wide window
- **THEN** each card shows its name, one summary line, its enable control and its details control, and no reason, time label, Run now, Sessions or delete

#### Scenario: Narrow pane in a wide window

- **WHEN** a bot tab is in a pane that leaves the Triggers page 500px wide, in a wide window
- **THEN** the triggers are shown as cards

#### Scenario: Wide page

- **WHEN** the Triggers page's content is wider than 520px
- **THEN** the triggers are a table with no details control

### Requirement: Attention on a closed card

A closed card SHALL show one short mark when its trigger needs attention, and none otherwise: Needs you when it waits for the user, else its status when that is in an attention or working tone, else Problem when its source has an error or gap, else the number of missed firings.

#### Scenario: Waiting for the user

- **WHEN** a trigger is waiting for the user, enabled or disabled
- **THEN** its closed card shows Needs you, without the reason or action

#### Scenario: Missed firings

- **WHEN** a healthy trigger has two missed firings
- **THEN** its closed card shows 2 missed

### Requirement: Trigger card details

Opening a card SHALL show its status, problem and missed firings, with Resume, Retry and Dismiss where they apply; its last firing, last check and next firing, each with a visible label; and Run now, Sessions and delete. A time without a value SHALL be omitted. A last firing's reason SHALL wrap to at most three lines. At most one card SHALL be open. The details control SHALL report whether its card is open. The card's buttons and enable control SHALL have pointer targets at least 36px high.

#### Scenario: Opening another card

- **WHEN** a card is open and a user opens another
- **THEN** the first closes

#### Scenario: Paused trigger

- **WHEN** a user opens the card of a trigger that paused while waiting for the user
- **THEN** it shows the reason, action and Resume, and its Next line shows Paused

#### Scenario: Confirming a delete

- **WHEN** a user chooses delete in an open card
- **THEN** the confirm and cancel controls are fully inside the list

#### Scenario: Pressing near the switch

- **WHEN** a user presses within the enable control's target but outside the drawn switch
- **THEN** the trigger is enabled or disabled, and the editor does not open

### Requirement: Narrow Coming up list

When the Triggers page's content is 520px wide or narrower, Coming up SHALL show its next firing, with a control that shows the rest. Each firing SHALL be on one line: its time, then its trigger's name, truncated if it does not fit.

#### Scenario: Coming up on a phone

- **WHEN** three firings are coming up
- **THEN** one is shown, and choosing Show all shows all three

## MODIFIED Requirements

### Requirement: Trigger table and editor sheet

The Triggers tab SHALL list a bot's triggers in a table, or as cards on a narrow page. Each row, or opened card, SHALL show the trigger's source, name and plain-words condition, its status, when it was last checked, its last firing, its next firing, an enable control, Run now, Sessions, and delete. Activating a row or card SHALL open the trigger editor as a sheet over the table. The sheet for a saved trigger SHALL also offer Sessions. Sessions SHALL open the bot's Sessions tab filtered to the sessions that trigger started, as specified by terminay-bots. Closing the sheet SHALL keep an unsaved draft for when the same trigger, or a new trigger, is opened again.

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
