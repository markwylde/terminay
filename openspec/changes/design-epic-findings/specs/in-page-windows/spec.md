## RENAMED Requirements

- FROM: `### Requirement: In-page windows are modal`
- TO: `### Requirement: Dialogs are modal`

## MODIFIED Requirements

### Requirement: Dialogs are modal

A content-sized in-page window is a dialog and SHALL be modal: a dimmed backdrop covers the page, the page behind takes no input, and focus stays inside. Opening it SHALL move focus into it. Escape, its close button, or a press on the backdrop SHALL close it and return focus to where it was, except while its work must finish. A press that begins inside it and ends on the backdrop SHALL NOT close it. A dialog SHALL sit above every window, and only the topmost SHALL take input and Escape.

#### Scenario: The page behind is inert

- **WHEN** About Terminay is open and a user presses Tab repeatedly
- **THEN** focus cycles through the controls of the dialog and never reaches the workspace behind

#### Scenario: Escape closes and focus returns

- **WHEN** a user opens Edit Tab from a menu and presses Escape
- **THEN** the dialog closes and focus returns to the control that opened it

#### Scenario: Pressing the backdrop

- **WHEN** a user presses the backdrop outside an open dialog
- **THEN** the dialog closes

#### Scenario: A resize that ends outside the window

- **WHEN** a user starts a drag inside a dialog, on its title bar or on text they are selecting, and releases the pointer over the backdrop
- **THEN** the dialog stays open

#### Scenario: A window that is busy

- **WHEN** the worktree sign-in window is saving a token and the user presses Escape or the backdrop
- **THEN** the window stays open and its close button is disabled until the save finishes

#### Scenario: A dialog over a window

- **WHEN** the remote pairing dialog is opened from the Settings window and the user presses Escape twice
- **THEN** the first Escape closes the pairing dialog and the Settings window stays open after both

### Requirement: Windows follow the viewport

An open in-page window SHALL stay reachable as the viewport changes: when it shrinks, the window SHALL move and, if needed, become smaller. At or below the compact breakpoint every in-page window SHALL fill the viewport and offer no move, resize, or maximise; a dialog SHALL keep its close button, and a management window SHALL be a page with Back at the start of its header. A content-sized window taller than the viewport SHALL scroll its body. Transitions SHALL be omitted under reduced motion.

#### Scenario: Shrinking the browser

- **WHEN** a window sits near the right edge and the browser is made narrower than the window's right edge
- **THEN** the window moves left to stay inside the viewport, and becomes narrower only when it no longer fits at its width

#### Scenario: Compact viewport

- **WHEN** a user opens Settings on a phone-width viewport
- **THEN** it fills the viewport as a page whose header starts with Back, shows no close or maximise button, cannot be dragged or resized, and Back leaves it

#### Scenario: A dialog on a compact viewport

- **WHEN** a user opens About Terminay on a phone-width viewport
- **THEN** it fills the viewport with a title bar and a close button

#### Scenario: Crossing the breakpoint and back

- **WHEN** a window is open and the viewport is narrowed past the compact breakpoint and then widened again
- **THEN** the window fills the viewport while compact and returns to its previous size and position afterwards

#### Scenario: Tall content in a short viewport

- **WHEN** the Edit Tab window is opened in a viewport shorter than its content
- **THEN** the window is no taller than the viewport, its title bar stays visible, and its body scrolls

#### Scenario: Reduced motion

- **WHEN** a user who prefers reduced motion opens or closes a window
- **THEN** it appears and disappears without animation

## ADDED Requirements

### Requirement: Management windows leave the page usable

Above the compact breakpoint an open management window SHALL NOT be modal: it SHALL have no backdrop, the page behind it SHALL take pointer and keyboard input, and focus SHALL be free to leave it. Opening it SHALL move focus into it. Escape SHALL NOT close it; its close button SHALL. Closing it SHALL return focus to the element outside it that last had focus.

#### Scenario: Working behind Settings

- **WHEN** Settings is open and a user presses a terminal behind it and types
- **THEN** the terminal takes the keys and Settings stays open

#### Scenario: Escape does not close a window

- **WHEN** Settings is open and a user presses Escape, with focus inside it or behind it
- **THEN** Settings stays open

#### Scenario: A resize that ends outside the window

- **WHEN** a user starts dragging a window's edge and releases the pointer over the page behind
- **THEN** the window stays open at its new size

#### Scenario: Focus returns to where the user was

- **WHEN** a user opens Settings, focuses a terminal behind it, and then closes Settings from its title bar
- **THEN** focus returns to that terminal, not to the control that opened Settings

### Requirement: One management window of each kind

There SHALL be at most one open management window of each kind, and windows of different kinds SHALL be open together. Asking for a window that is already open SHALL bring it above the other windows and move focus into it without changing its size or position. Pressing or focusing a window SHALL bring it above the other windows. A dialog SHALL stay above every management window, and opening one SHALL NOT close a window.

#### Scenario: Asking for Settings again

- **WHEN** Settings is open behind the performance log and a user chooses Settings from the menu
- **THEN** there is still one Settings window, at the same size and position, now above the performance log and holding focus

#### Scenario: Pressing a covered window

- **WHEN** two management windows overlap and a user presses the one behind
- **THEN** it comes above the other

#### Scenario: A dialog while a window is open

- **WHEN** Settings is open and a user opens Edit Tab from a terminal tab's menu
- **THEN** Edit Tab opens above Settings, and Settings is still open when Edit Tab closes
