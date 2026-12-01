## ADDED Requirements

### Requirement: The status bar is made of items
Everything the status bar shows SHALL be an item: Terminal or file, Server load, Pixel, Devices, Space and Separator. Each item SHALL be in the bar, in the popup, or not used. The bar SHALL draw its items in their arranged order. Space SHALL take the spare width. Separator SHALL draw a line. With nothing saved, the bar SHALL hold Terminal or file, Server load, Pixel and Devices, in that order, and the popup SHALL be empty.

#### Scenario: Nothing saved
- **WHEN** a user opens Terminay on a device with no saved arrangement
- **THEN** the bar shows the focused summary, then Server load when it is turned on, then Pixel, then Devices, and no popup button

#### Scenario: An item moved to the start
- **WHEN** a user moves Devices to the start of the bar
- **THEN** the remote access indicator is the first thing in the bar and still opens the connection menu

#### Scenario: Space and Separator
- **WHEN** a user puts Space and then Separator in the bar after Devices
- **THEN** the line is drawn at the end of the bar, because Space takes the width before it

### Requirement: Other requirements describe the default arrangement
Where another requirement of this capability names a side of the bar or the order of two items, it SHALL describe the default arrangement. An item that is moved SHALL keep its content and behaviour. An item that is not used SHALL NOT be drawn, and Pixel that is not used SHALL have no dock on that device while the bar is shown.

#### Scenario: The focused summary is not used
- **WHEN** a user sets Terminal or file to not used
- **THEN** the bar shows no title, folder or branch, and the other items stay

#### Scenario: Pixel is not used
- **WHEN** a user sets Pixel to not used on a server with Pixel enabled
- **THEN** the bar shows no Pixel dock on that device

### Requirement: The popup opens from the end of the bar
While an item is in the popup, the bar SHALL end in a More button. Pressing it SHALL open the popup joined to the button as one shape, or as a sheet in the compact chrome layout. The popup SHALL list its items in order, each under its name. Escape or a press outside SHALL close it and return focus to the button. With no item in the popup there SHALL be no More button. Space and Pixel SHALL NOT be placed in the popup.

#### Scenario: An item in the popup
- **WHEN** a user moves Terminal or file to the popup and presses the More button
- **THEN** the popup opens from the end of the bar and shows the focused summary under its name

#### Scenario: An empty popup
- **WHEN** no item is in the popup
- **THEN** the bar shows no More button

#### Scenario: Compact chrome
- **WHEN** the More button is pressed in the compact chrome layout
- **THEN** the popup opens as a sheet at the bottom with a title and Close

### Requirement: Items are arranged in Settings
Settings SHALL list the items under Appearance, Status Bar, in three groups: Bar, Popup and Not used. A user SHALL move an item by dragging it to a group or onto another item, and SHALL be able to make every move from the item's menu: a step earlier or later, to the bar, to the popup, or not used. A move SHALL apply to the open workspace at once and save without a Save button. Reset status bar SHALL restore the default arrangement.

#### Scenario: Moving from the menu
- **WHEN** a user opens the menu of Devices and chooses Move left
- **THEN** Devices moves one place earlier in the bar, in Settings and in the workspace

#### Scenario: Dragging to the popup
- **WHEN** a user drags Devices onto the Popup group
- **THEN** Devices leaves the bar and the More button appears

#### Scenario: Reset
- **WHEN** a user presses Reset status bar
- **THEN** every item returns to its default place and order

### Requirement: The arrangement is kept per device
The arrangement SHALL be a device-local preference that persists across reloads and restarts, and SHALL apply to the regular and the compact chrome layout alike. A stored arrangement that names an unknown item, repeats an item, or puts an item where it cannot go SHALL have that entry dropped. A stored value that is not an arrangement SHALL be read as the default.

#### Scenario: Reload
- **WHEN** a user arranges the bar and reloads the workspace
- **THEN** the bar shows the same items in the same places and order

#### Scenario: Another device
- **WHEN** a user arranges the bar on one device and opens the same server on another
- **THEN** the other device keeps its own arrangement

### Requirement: Nothing is measured while it is out of view
Server load SHALL be watched only while it is in view: in a shown bar, or in the popup while the popup is open. Not used, in a closed popup, or with the bar hidden, the device SHALL NOT ask the server to sample its host. The focused terminal's working directory SHALL NOT be fetched while Terminal or file is not drawn.

#### Scenario: Server load in a closed popup
- **WHEN** Server load is in the popup and the popup is closed
- **THEN** the device holds no host stats watch

#### Scenario: The popup opens
- **WHEN** the user opens the popup that holds Server load
- **THEN** the device starts watching and the figures fill in
