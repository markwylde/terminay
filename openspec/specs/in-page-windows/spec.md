# in-page-windows Specification

## Purpose
Terminay's browser client draws its management surfaces, such as Settings, as in-page windows that share one frame: they are moved by the title bar, resized, maximised, modal, and remember their geometry per browser.

## Requirements

### Requirement: One frame for every in-page window

Every window or dialog Terminay presents inside the page SHALL be drawn in one shared frame: a title bar with the title and a close button at its trailing end, above a body. The frame SHALL supply border, radius, shadow and backdrop; content SHALL NOT draw a second frame, title or close control. This covers Settings, the Performance log, About, Edit Tab, Edit Project, MCP install, remote pairing, worktree sign-in, the shell profile editor and the application update dialog.

#### Scenario: Settings in a browser

- **WHEN** a user opens Settings on a host without native windows
- **THEN** it appears in the shared frame with a title bar reading "Settings" and a close button, and the content shows no second "Settings" heading or "Close" button

#### Scenario: About

- **WHEN** a user opens About Terminay on a host without native windows
- **THEN** it appears in the shared frame with a title bar and a close button, and the close button does not overlap the artwork

#### Scenario: Editing a tab or project

- **WHEN** a user opens Edit Tab or Edit Project in the page
- **THEN** it appears in the shared frame with a title bar naming what is being edited and a close button

#### Scenario: A small dialog

- **WHEN** the MCP install, remote pairing, worktree sign-in, shell profile editor, or application update dialog opens
- **THEN** it appears in the shared frame, identical in title bar, border, radius, shadow, and backdrop to every other dialog

#### Scenario: Not a window

- **WHEN** a confirmation prompt, the Command Bar, or the compact switcher opens
- **THEN** it is not drawn in the window frame

### Requirement: Windows are moved by their title bar

A user SHALL be able to move an in-page window by dragging its title bar with a mouse, pen, or touch. The window SHALL follow the pointer for the whole drag, including while the pointer is over embedded content or outside the window. A window SHALL NOT be movable to a place where its title bar cannot be reached: the whole title bar height and at least 160 px of its width SHALL stay inside the viewport. A press on a title bar control SHALL activate that control and SHALL NOT start a drag.

#### Scenario: Dragging a window aside

- **WHEN** a user drags the title bar of the Settings window 200 px to the right
- **THEN** the window moves 200 px to the right and stays there on release

#### Scenario: Dragging past the edge

- **WHEN** a user drags a window's title bar beyond the top or far past a side of the viewport
- **THEN** the window stops with its title bar fully below the top edge and at least 160 px of the title bar inside the viewport

#### Scenario: Dragging over embedded content

- **WHEN** a user drags the About window and the pointer passes over the About artwork
- **THEN** the window keeps following the pointer until release

#### Scenario: Pressing close

- **WHEN** a user presses the close button in a title bar and releases on it
- **THEN** the window closes and does not move

### Requirement: Management windows are resized from edges and corners

Settings and the Performance log are the management windows, and SHALL be resizable by dragging any edge or corner. The edge opposite the one dragged SHALL stay where it is. A window SHALL NOT become smaller than 480 px wide or 320 px high, and SHALL NOT be resized beyond the viewport. The pointer SHALL show the matching resize cursor over each edge and corner. About, Edit Tab, Edit Project, and the small dialogs SHALL take the size of their content and SHALL offer no resize affordance.

#### Scenario: Widening from the right edge

- **WHEN** a user drags the right edge of the Settings window 150 px to the right
- **THEN** the window becomes 150 px wider and its left edge does not move

#### Scenario: Resizing from a corner

- **WHEN** a user drags the top-left corner of the Performance log window up and to the left
- **THEN** the window grows in both directions and its bottom-right corner does not move

#### Scenario: Shrinking past the minimum

- **WHEN** a user drags an edge of a management window inward past its minimum size
- **THEN** the window stops at 480 px wide or 320 px high

#### Scenario: A content-sized window

- **WHEN** a user moves the pointer over the edges of the About window or the Edit Tab window
- **THEN** no resize cursor appears and dragging an edge does not change the window's size

### Requirement: Management windows maximise and restore

The title bar of Settings and of the Performance log SHALL carry a maximise button beside the close button. Activating it, or double-clicking the title bar, SHALL make the window fill the viewport. Activating it again, or double-clicking the title bar again, SHALL return the window to the size and position it had before. A maximised window SHALL NOT be moved or resized. Content-sized windows SHALL NOT have a maximise button and SHALL NOT respond to a double-click on the title bar.

#### Scenario: Maximising

- **WHEN** a user activates the maximise button on the Settings window
- **THEN** the window fills the viewport and the button indicates that it now restores

#### Scenario: Restoring

- **WHEN** a user double-clicks the title bar of a maximised window
- **THEN** the window returns to the size and position it had before it was maximised

#### Scenario: No maximise on About

- **WHEN** a user opens About Terminay
- **THEN** its title bar shows a close button and no maximise button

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

### Requirement: Management window geometry is remembered per browser

The size, position, and maximised state of Settings and of the Performance log SHALL each be remembered per browser profile and restored when that window next opens, including after a reload, corrected to the viewport so it opens fully reachable. With none remembered a window SHALL open centred at its default size. Content-sized windows SHALL open centred every time. Remembered geometry SHALL hold only numbers and the maximised flag, SHALL NOT be sent to a server, and SHALL be optional.

#### Scenario: Reopening after a reload

- **WHEN** a user resizes and moves the Settings window, closes it, reloads the page, and opens Settings again
- **THEN** the window opens at the size and position it was left at

#### Scenario: Each window keeps its own geometry

- **WHEN** a user resizes Settings and then opens the Performance log for the first time
- **THEN** the Performance log opens centred at its default size

#### Scenario: Remembered geometry no longer fits

- **WHEN** a window was left at 1400 px wide and is next opened in a browser 1000 px wide
- **THEN** it opens no wider than the viewport with its title bar fully visible

#### Scenario: Storage is unavailable

- **WHEN** browser storage is disabled and a user opens Settings
- **THEN** the window opens centred at its default size and can be moved, resized, and closed

#### Scenario: An edit dialog reopens centred

- **WHEN** a user moves the Edit Tab window, closes it, and opens it again
- **THEN** it opens centred

### Requirement: Windows follow the viewport

An open in-page window SHALL stay reachable as the viewport changes: when it shrinks, the window SHALL move and, if needed, become smaller. Below 600 px wide every in-page window SHALL fill the viewport and offer no move, resize, or maximise; a dialog SHALL keep its close button, and a management window SHALL be a page with one header whose Back steps up one level. A content-sized window taller than the viewport SHALL scroll its body. Transitions SHALL be omitted under reduced motion.

#### Scenario: Shrinking the browser

- **WHEN** a window sits near the right edge and the browser is made narrower than the window's right edge
- **THEN** the window moves left to stay inside the viewport, and becomes narrower only when it no longer fits at its width

#### Scenario: Compact viewport

- **WHEN** a user opens Settings on a phone-width viewport
- **THEN** it fills the viewport as a page with one header that starts with Back, shows no close or maximise button, and cannot be dragged or resized

#### Scenario: Crossing the breakpoint and back

- **WHEN** a window is open and the viewport is narrowed past the compact breakpoint and then widened again
- **THEN** the window fills the viewport while compact and returns to its previous size and position afterwards

#### Scenario: Tall content in a short viewport

- **WHEN** the Edit Tab window is opened in a viewport shorter than its content
- **THEN** the window is no taller than the viewport, its title bar stays visible, and its body scrolls

#### Scenario: Reduced motion

- **WHEN** a user who prefers reduced motion opens or closes a window
- **THEN** it appears and disappears without animation

#### Scenario: One way back on a phone page

- **WHEN** a user has a macro open in Settings on a phone-width viewport and presses Back three times
- **THEN** the header shows in turn the macro under Back to Macros, Macros under Back to Settings, and Settings under Back to the workspace, each name once, and the third press leaves Settings

#### Scenario: The breakpoint is 600 px

- **WHEN** Settings is open and the viewport is 600 px wide, and then 599 px wide
- **THEN** it is a window at 600 px and a page at 599 px

#### Scenario: A dialog on a compact viewport

- **WHEN** a user opens About Terminay on a phone-width viewport
- **THEN** it fills the viewport with a title bar and a close button

### Requirement: A window title fits its title bar

An in-page window's title SHALL stay on one line in its title bar. A title wider
than the space beside the window's controls SHALL be cut with an ellipsis and
SHALL offer its full text as a tooltip. The window's accessible name SHALL remain
the full title.

#### Scenario: A long title

- **WHEN** an in-page window opens with a title wider than its title bar
- **THEN** the title is shown on one line ending in an ellipsis, hovering it shows the full title, and the window's accessible name is the full title

#### Scenario: A short title

- **WHEN** an in-page window opens with a title that fits its title bar
- **THEN** the title is shown in full on one line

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
