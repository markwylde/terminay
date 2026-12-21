## ADDED Requirements

### Requirement: Compact chrome row position

The compact chrome row's position SHALL be a device-local preference, **Header position** under Appearance › Phone layout, offering Top and Bottom. It SHALL persist across restarts, default to Top, and treat any unrecognised stored value as Top. With Bottom, the row SHALL be drawn along the bottom edge of the workspace, below the workspace content and any shown status bar, with the same controls and order, clear of the device's bottom safe area.

#### Scenario: Default position

- **WHEN** a phone user opens Terminay at 390px wide on a device with no saved header position
- **THEN** the compact chrome row is along the top edge of the workspace

#### Scenario: Header at the bottom

- **WHEN** the user chooses Bottom for Header position and the workspace is 390px wide
- **THEN** the compact chrome row is along the bottom edge of the workspace, below the workspace content, and nothing overlaps it

#### Scenario: Header at the bottom with the status bar shown

- **WHEN** the header position is Bottom, the workspace is 390px wide, and the compact status bar is shown
- **THEN** the status bar sits directly above the compact chrome row and neither overlaps the workspace content

### Requirement: Header position applies only to phone layouts

The header position preference SHALL apply only at 640px and narrower, in a host that draws no native window controls over the compact chrome row. Everywhere else the workspace chrome SHALL stay at the top.

#### Scenario: Wide layout ignores the preference

- **WHEN** the header position is Bottom and the workspace is wider than 640px
- **THEN** the workspace chrome is at the top, as it is with the preference at Top

#### Scenario: Native window controls keep the row on top

- **WHEN** the header position is Bottom and a Desktop window that draws native window controls over the row is 640px wide or narrower
- **THEN** the compact chrome row stays along the top edge, clear of the window controls

### Requirement: Bottom compact chrome row gives way to the software keyboard

While a touch device's software keyboard is visible, a bottom compact chrome row and any compact status bar SHALL be collapsed and hidden from touch, focus and assistive technology, so the terminal's keyboard accessory row sits directly on top of the keyboard with no chrome between them or over either of them. Both SHALL return when the keyboard is dismissed. The compact layout SHALL stay in effect throughout.

#### Scenario: Keyboard open with the header at the bottom

- **WHEN** the header position is Bottom and the software keyboard is up for a focused terminal
- **THEN** the compact chrome row is hidden and the keyboard accessory row's bottom edge meets the top of the keyboard

#### Scenario: Keyboard raised by another field

- **WHEN** the header position is Bottom and the software keyboard is up for a text field outside the terminal
- **THEN** the compact chrome row is hidden until the keyboard is dismissed

#### Scenario: Keyboard dismissed with the header at the bottom

- **WHEN** the header position is Bottom and the software keyboard is dismissed
- **THEN** the compact chrome row is shown along the bottom edge again

#### Scenario: Keyboard open with the header at the top

- **WHEN** the header position is Top and the software keyboard is up for a focused terminal
- **THEN** the keyboard accessory row's bottom edge meets the top of the keyboard
