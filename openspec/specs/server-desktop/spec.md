# server-desktop Specification

## Purpose

The server desktop is the graphical desktop of the computer a Terminay server runs on, shown in the workspace. This capability covers how a user controls it from each kind of device.

## Requirements

### Requirement: A Keyboard button on touch devices

On a device whose primary pointer is touch, the bar of a desktop tab SHALL show a Keyboard button while the tab holds the live viewer and its window controls a connected desktop. The button SHALL carry an icon and the word Keyboard, SHALL be at least 44 pixels high, and SHALL sit at the end of the bar, before the clipboard state and the menu. Nowhere else SHALL show it.

Activating the button SHALL raise the device's keyboard and show the button pressed. Activating it again, or dismissing the keyboard by the device's own means, SHALL lower the keyboard and show the button not pressed. The keyboard SHALL also be lowered when the window gives up or loses control, when the desktop disconnects or reconnects, when the tab leaves the screen or stops holding the live viewer, and when the primary pointer stops being touch. It SHALL then stay lowered until the user asks for it.

#### Scenario: Raising and lowering

- **WHEN** a user on a phone who controls the desktop taps Keyboard, and then taps it again
- **THEN** the keyboard is raised and the button is pressed after the first tap, and the keyboard is lowered and the button is not pressed after the second

#### Scenario: Narrow phone

- **WHEN** the bar with the Keyboard button is shown 320 pixels wide
- **THEN** every control in it is on screen, and the Keyboard button is at least 44 pixels high and comes before the clipboard state and the menu

#### Scenario: Keyboard dismissed by the device

- **WHEN** the user dismisses the keyboard with the device's own control, whether or not the device also moves focus
- **THEN** the button is not pressed, and the next tap on it raises the keyboard

#### Scenario: Giving up control

- **WHEN** the keyboard is raised and the user gives up control
- **THEN** the keyboard is lowered, the button is gone, and further typing does not reach the desktop

#### Scenario: Control taken by another device

- **WHEN** the keyboard is raised and another device takes control
- **THEN** the keyboard is lowered and the button is gone

#### Scenario: Desktop reconnects

- **WHEN** the desktop disconnects while the keyboard is raised, and the user reconnects it
- **THEN** the keyboard is lowered by the disconnection, and the button returns not pressed

#### Scenario: Leaving the tab

- **WHEN** the keyboard is raised and the user shows another tab, then returns to the desktop tab
- **THEN** the keyboard is lowered and the button is not pressed

#### Scenario: No button

- **WHEN** a user's primary pointer is a mouse, or their window only views the desktop, or the place is a tab showing a copy or the dropdown
- **THEN** there is no Keyboard button

### Requirement: Typing on the desktop from a touch device

While the keyboard is raised, the desktop SHALL receive the text the user enters, in any script, including text the device inserts in place of what was typed, so that a program on the desktop ends with the same text. It SHALL also receive Backspace, including when the user has entered nothing since the keyboard was raised, and Enter, Tab, Escape, Delete and the keys that move the caret. No key SHALL be left held on the desktop.

Tapping the desktop SHALL act on the desktop and leave the keyboard raised. Pasting SHALL follow the clipboard rules of a controlling window and leave the keyboard raised. Terminay SHALL NOT store or log what is typed, and SHALL NOT keep it once the keyboard is lowered.

#### Scenario: Typing text

- **WHEN** the keyboard is raised and the user types `Héllo €😀`
- **THEN** the desktop receives those characters in order

#### Scenario: Correction

- **WHEN** the user types `teh` and the device replaces it with `the`
- **THEN** the desktop receives the Backspaces and characters that turn `teh` into `the`

#### Scenario: Backspace before typing

- **WHEN** the keyboard has just been raised and the user presses Backspace three times
- **THEN** the desktop receives Backspace three times

#### Scenario: Keys that are not text

- **WHEN** the keyboard is raised and the user presses Enter, Tab, Escape and Left Arrow
- **THEN** the desktop receives each of them once, and the keyboard stays raised

#### Scenario: Tapping the desktop

- **WHEN** the keyboard is raised and the user taps the desktop
- **THEN** the desktop receives the click, the keyboard stays raised, and what is typed next reaches the desktop

#### Scenario: Pasting

- **WHEN** the keyboard is raised, and the user pastes with a hardware keyboard's shortcut or the device's own Paste
- **THEN** the desktop receives the pasted text, no modifier stays held there, the keyboard stays raised, and a later correction does not reach the pasted text

#### Scenario: Shortcut the desktop is not sent

- **WHEN** the keyboard is raised and the user presses Ctrl+A on a hardware keyboard and then Backspace
- **THEN** the desktop receives one Backspace

#### Scenario: Lowering forgets the text

- **WHEN** the user types on the desktop and lowers the keyboard
- **THEN** the text is no longer held anywhere in the page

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
