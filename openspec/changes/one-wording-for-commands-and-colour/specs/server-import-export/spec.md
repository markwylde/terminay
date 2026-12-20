## MODIFIED Requirements

### Requirement: Import & Export is a Desktop Settings category

Settings SHALL have an **Import & export** category in its Connections group,
offered only when the host kind is Desktop. The Terminay application menu SHALL
carry **Import & export** directly below **Settings**, and the Command bar
SHALL offer **Show import & export**. Both SHALL open or focus the Settings window at
that category. Browser hosts SHALL NOT show the category, the menu item, or the
command.

#### Scenario: Opening from the application menu

- **WHEN** a Desktop user chooses Terminay, **Import & export**
- **THEN** the Settings window opens or is focused with the Import & export category selected

#### Scenario: Browser host

- **WHEN** Settings renders on a browser host
- **THEN** it has no Import & export category and the Command bar offers no **Show import & export** command
