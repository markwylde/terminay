## ADDED Requirements

### Requirement: Typing on the desktop from a touch device

On a device whose primary pointer is touch, a desktop tab SHALL show a Keyboard button while it holds the live viewer, its window controls the desktop and the desktop is connected. The button SHALL carry an icon and the word Keyboard, SHALL be at least 44 pixels high, and SHALL come after the control button and before the clipboard state and the menu. On a device whose primary pointer is a mouse, in a view-only tab, in a tab that shows a copy, and in the dropdown there SHALL be no such button.

Activating the button SHALL raise the device's keyboard and show the button pressed. Activating it again, or dismissing the keyboard by the device's own means, SHALL lower the keyboard and show the button not pressed. Tapping the desktop SHALL act on the desktop and leave the keyboard as it was. The keyboard SHALL be lowered when the window gives up or loses control, when the desktop disconnects or reconnects, and when the tab leaves the screen. It SHALL NOT be raised again until the user asks.

While the keyboard is raised, the desktop SHALL receive:

- the text the user enters, in any script, including text the device inserts in place of what was typed, so that the program on the desktop ends with the same text;
- Backspace, also when the user has entered nothing since the keyboard was raised;
- Enter, Tab, Escape and the arrow keys.

Text entered for the desktop SHALL NOT be stored or logged, and SHALL NOT act as a Terminay shortcut.

#### Scenario: Raising and lowering

- **WHEN** a user on a phone who controls the desktop taps Keyboard, and then taps it again
- **THEN** the keyboard is raised and the button is pressed after the first tap, and the keyboard is lowered and the button is not pressed after the second

#### Scenario: Typing text

- **WHEN** the keyboard is raised and the user types `Héllo €`
- **THEN** the desktop receives those characters in order

#### Scenario: Correction

- **WHEN** the user types `teh` and the device replaces it with `the`
- **THEN** the desktop receives the Backspaces and characters that turn `teh` into `the`

#### Scenario: Backspace before typing

- **WHEN** the keyboard has just been raised and the user presses Backspace three times
- **THEN** the desktop receives Backspace three times

#### Scenario: Keys that are not text

- **WHEN** the keyboard is raised and the user presses Enter, Tab, Escape and Left Arrow
- **THEN** the desktop receives each of them once, and focus stays with the desktop

#### Scenario: Tapping the desktop

- **WHEN** the keyboard is raised and the user taps the desktop
- **THEN** the desktop receives the click, the keyboard stays raised, and what is typed next reaches the desktop

#### Scenario: Keyboard dismissed by the device

- **WHEN** the user dismisses the keyboard with the device's own control
- **THEN** the button is not pressed, and the next tap on it raises the keyboard

#### Scenario: Giving up control

- **WHEN** the keyboard is raised and the user gives up control
- **THEN** the keyboard is lowered, the button is gone, and further typing does not reach the desktop

#### Scenario: Mouse

- **WHEN** a user whose primary pointer is a mouse controls the desktop
- **THEN** the bar shows no Keyboard button
