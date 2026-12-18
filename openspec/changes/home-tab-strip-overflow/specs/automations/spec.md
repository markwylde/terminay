## ADDED Requirements

### Requirement: New automation reuses its open draft

New automation SHALL bring that server's open new automation tab that it started blank to the front, with everything typed into it, and SHALL open a new automation tab only when there is none. Duplicate, and a starting point that fills in the form, SHALL each open a new automation tab of their own every time.

#### Scenario: New automation twice

- **WHEN** a user activates New automation, types a name, and activates New automation again
- **THEN** one new automation tab is open, in front, with the name as typed

#### Scenario: Duplicate beside a draft

- **WHEN** a user activates New automation and then Duplicate on an automation
- **THEN** two new automation tabs are open, each holding its own fields

## MODIFIED Requirements

### Requirement: Automation tabs

Each of the following SHALL be shown in a Home tab of its own: an automation, with its definition in plain words, its controls, and its run history; an automation's editor; a new automation being created; a single run, with its outcome, duration, and output; and an automation terminal. Opening an automation, an automation's editor, a run, or an automation terminal that already has a tab SHALL bring that tab to the front rather than opening a second. Several new automation drafts MAY be open at once. A tab SHALL be titled with the automation's name, a new automation's tab with the name typed so far or "New automation", and a run's tab with the automation's name and the run's start time. With more than one connection attached, a tab SHALL name the server that owns what it shows.

Saving in an editor or a new automation tab SHALL close that tab and bring the saved automation's tab to the front, opening it where it is not open. Cancelling SHALL close the tab and change nothing. A save the server refuses SHALL keep the tab open with everything typed and SHALL say why.

A tab SHALL follow what it shows. When an automation is renamed, its tabs SHALL take the new name. When an automation is deleted, on this or any other client, its tab, its editor, and its runs' tabs SHALL close. When a run is deleted, pruned, or aged out, its tab SHALL close. When a connection is no longer attached, the tabs showing that server's automations, runs, and terminals SHALL close.

#### Scenario: Automation and run side by side

- **WHEN** a user opens an automation and then opens one of its runs
- **THEN** the automation's tab and the run's tab are both open and can be arranged side by side

#### Scenario: Opening the same automation twice

- **WHEN** a user activates an automation whose tab is already open
- **THEN** that tab comes to the front and no second tab opens

#### Scenario: Two drafts at once

- **WHEN** a user activates Duplicate on two automations
- **THEN** two new automation tabs are open, each holding its own fields

#### Scenario: Saving a new automation

- **WHEN** a user saves a new automation tab
- **THEN** that tab closes, the automation's tab opens in front, and the automation is in the list

#### Scenario: Refused save

- **WHEN** the server refuses a save
- **THEN** the tab stays open with every field as typed and shows the reason

#### Scenario: Automation deleted elsewhere

- **WHEN** another client deletes an automation whose tab and editor are open on this device
- **THEN** both tabs close
