## ADDED Requirements

### Requirement: A size too small to show leaves the desktop's size

A request for a desktop of less than 32 pixels in either direction SHALL leave the desktop at the size it has with its screen connected, and SHALL NOT hold back another request. A desktop tab that is hidden or smaller than that SHALL NOT ask the desktop to take its size, and SHALL ask again once it is large enough.

#### Scenario: Collapsed tab

- **WHEN** the desktop tab in use on the controlling client collapses to nothing while the desktop is 1139 by 900
- **THEN** the desktop stays 1139 by 900 and its screen stays connected

#### Scenario: One short side

- **WHEN** a control stream asks for a desktop of 20 by 700 pixels
- **THEN** the desktop keeps its size and its screen stays connected

#### Scenario: Smallest size

- **WHEN** a control stream asks for a desktop of 32 by 32 pixels
- **THEN** the desktop becomes 32 by 32

#### Scenario: Collapsed tab returns

- **WHEN** a collapsed desktop tab in use on the controlling client becomes 450 by 900
- **THEN** the desktop becomes 450 by 900

### Requirement: Display settings open only when asked for

The desktop SHALL open its Display settings window only when a user or a program asks for it. A change to the desktop's size, or its screen disconnecting and connecting again, SHALL NOT open it, including on a desktop where the window was opened before.

#### Scenario: Screen returns

- **WHEN** the desktop's screen disconnects and connects again
- **THEN** no Display settings window opens

#### Scenario: Screen returns after the window was used

- **WHEN** a user has opened and closed Display settings, and the desktop's screen later disconnects and connects again
- **THEN** no Display settings window opens

#### Scenario: Asked for

- **WHEN** a user opens Display from the application menu
- **THEN** the Display settings window opens

#### Scenario: Asked for by a program

- **WHEN** a program on the desktop starts Display settings
- **THEN** the Display settings window opens
