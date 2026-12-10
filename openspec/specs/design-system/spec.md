# design-system Specification

## Purpose

Define the shared UI package: the layout, sizing, control, status and formatting contract its components keep, the kitchen sink that shows them, and the written rules and agent skill that go with them.

## Requirements

### Requirement: One package owns shared UI
The design system package SHALL provide the tokens, layout parts, controls, status marks and formatters that product screens share. It SHALL NOT import product code, Electron, Node or a transport.

#### Scenario: Package stands alone
- **WHEN** the workspace boundary check runs
- **THEN** the package depends on nothing except React and its icon set

### Requirement: One left edge at every width
Every page part SHALL start its visible content on the page edge: 16px when its page is under 600px wide and 24px from 600px. On a launch page the edge SHALL be measured from the launch column rather than from the pane. A label that follows a mark SHALL start 28px after the edge, whatever the mark. A bot or person header is the only part whose label starts later.

#### Scenario: Parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every mark, heading and field text starts 16px in, and every label beside a mark starts 44px in

#### Scenario: Parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every mark, heading and field text starts 24px in, and every label beside a mark starts 52px in

#### Scenario: Parts are measured on a launch page
- **WHEN** the kitchen sink's launch page is shown at 1440px
- **THEN** every mark and heading starts 24px from the launch column's edge, and every label beside a mark starts 52px from it

#### Scenario: Nothing scrolls sideways
- **WHEN** a kitchen sink page is shown at any width from 320px
- **THEN** the page itself does not scroll sideways

### Requirement: The pane decides layout and the pointer decides size
A page SHALL choose its layout from the width of the pane that holds it. Control and row sizes SHALL follow the device's main pointer at every width: targets are at least 44px for touch and 32px for a mouse, and rows are 48px or 60px for touch and 36px or 52px for a mouse, for one and two lines.

#### Scenario: Narrow pane in a wide window
- **WHEN** a page is in a 360px pane of a wide window used with a mouse
- **THEN** it shows the phone layout with mouse-sized rows

#### Scenario: Wide touchscreen
- **WHEN** a page is 1024px wide and the main pointer is touch
- **THEN** it shows the wide layout with touch-sized rows

### Requirement: Row backgrounds hang outside the edge
A row's text SHALL stay on the edge while its background reaches past it: to both sides of the page under 600px, and by 12px with a 6px radius from 600px. A selected row SHALL have a fill and a 2px accent bar at its left.

#### Scenario: Selected row
- **WHEN** a row is selected on a wide page
- **THEN** its fill and bar start 12px before its text, and its text has not moved

### Requirement: Menus and choices are one shape with their button
Under 600px of window, a menu or choice SHALL open as a titled sheet at the bottom. From 600px it SHALL open joined to its button, as one fill and outline. Only one SHALL be open at a time. Escape, Back, Close and pressing outside SHALL dismiss it and return focus to its button.

#### Scenario: Keyboard use
- **WHEN** a menu is open and the arrow keys, Home, End, Enter or a letter is pressed
- **THEN** focus moves among the options, and Enter chooses one and returns focus to the button

#### Scenario: Long choice
- **WHEN** a choice has more than seven options
- **THEN** its list has a search field, and Escape clears the search before it closes the list

### Requirement: Text fields line up with their labels
Field text SHALL start directly under its label at every width. A field's line SHALL have at least 3:1 contrast with the page. An error SHALL replace the line and put its message on the edge, tied to the field for assistive technology.

#### Scenario: Field error
- **WHEN** a field has an error
- **THEN** its line is the error colour, and a screen reader reads the message with the field

### Requirement: Eight status words
The status component SHALL show exactly Working, Needs you, Queued, Done, Failed, Stopped, Idle or Offline, each with its own shape and its word.

#### Scenario: Status is not colour alone
- **WHEN** any two statuses are shown without colour
- **THEN** their shapes and words differ

### Requirement: Sizes and times are written one way
Formatters SHALL write sizes with 1,024-byte units, past times as now, minutes, hours, days, then a date, coming times with a day and clock time, and durations with at most two units. A date outside the current year SHALL carry its year.

#### Scenario: Ages
- **WHEN** a time is 30 seconds, 4 minutes, 13 hours and 6 days ago
- **THEN** it is written as "now", "4m", "13h" and "6d ago"

### Requirement: Confirmation starts on the safe answer
A confirmation SHALL name the thing and its loss, put the verb on its button, start focus on Cancel, and keep focus inside it until dismissed.

#### Scenario: Confirmation opens from a menu
- **WHEN** a menu item opens a confirmation
- **THEN** the menu has closed, Cancel has focus, and Escape cancels it

### Requirement: A kitchen sink shows every component
One command SHALL open a kitchen sink that shows every exported component in its states, at a chosen width, with a touch setting and rulers, and that contains the rules.

#### Scenario: New component without an entry
- **WHEN** a component is exported without a kitchen sink entry
- **THEN** the package's tests fail and name it

### Requirement: Rules are written once for people and agents
The package SHALL hold each rule once, with its number, text, do, don't and what checks it. The agent skill SHALL point to those files rather than restating them.

#### Scenario: Rules and guide disagree
- **WHEN** a rule's number or title differs between the rules and the visual guide
- **THEN** the package's tests fail and name it

### Requirement: The design root wraps the workspace window
The workspace window SHALL render inside one design root, so any screen can use the shared parts and their overlays. A screen that uses none of them SHALL look and behave as it does without the root: the package SHALL style only its own parts, pages and overlay layer. Shared overlays SHALL open above every other layer in the window.

#### Scenario: A screen not built from shared parts
- **WHEN** a screen that uses no shared part is shown
- **THEN** its text, boxes, focus rings and buttons are styled only by its own rules

#### Scenario: A shared part on an older screen
- **WHEN** a shared button or dialog is used on a screen with its own element styles
- **THEN** the part looks as it does in the kitchen sink

### Requirement: Product screens word sizes and times one way
Every product screen SHALL word file sizes, ages, coming times and durations with the shared formatters. A screen MAY say "—" or "Unknown" where there is no value. Live clocks, latencies in milliseconds, and limits stated in settings are not covered.

#### Scenario: The same file on two screens
- **WHEN** a 1,048,576-byte file is listed in the status bar, a bot's files and a recording row
- **THEN** each says "1 MB"

#### Scenario: Ages
- **WHEN** a notification, a bot session and a pull request are each three minutes old
- **THEN** each says "3m"

### Requirement: Product confirmations use the shared dialog
A product screen SHALL ask before a destructive or irreversible action only through the shared confirmation, and SHALL NOT open a browser dialog. The title SHALL name the thing, the body SHALL say what is lost or what happens, and the confirming button SHALL carry the action's verb. A failure SHALL be reported where the screen reports errors, not as a dialog.

#### Scenario: Deleting a file
- **WHEN** the user deletes `build.log` from the file explorer
- **THEN** a dialog titled "Delete build.log?" opens with focus on Cancel and a "Delete" button

#### Scenario: Closing a busy terminal
- **WHEN** the user closes a terminal with a running process
- **THEN** a dialog titled "Close this terminal?" says the process ends, with a "Close" button

#### Scenario: Declining
- **WHEN** the user presses Cancel or Escape
- **THEN** nothing is deleted or closed and focus returns to where it was

### Requirement: Shared parts follow the system's light or dark setting
The shared parts SHALL take their colours from tokens that have a light value and a dark value, chosen by the system's colour setting. In both, body text, secondary text, links and error text SHALL have at least 4.5:1 contrast on the page, row, overlay and selected grounds, and a field's line at least 3:1. Sizes, spacing and layers SHALL be the same in both.

#### Scenario: A light system
- **WHEN** the system colour setting is light
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A dark system
- **WHEN** the system colour setting is dark
- **THEN** shared pages, rows and overlays have dark grounds and light text

### Requirement: Settings are grouped in cards
The package SHALL offer a card that groups settings on one ground, with a line between each setting, so that no label or help text sits on the bare page. Under 600px the card SHALL be a band that reaches both edges of the pane, and the pane SHALL NOT keep a scrollbar's width free beside it. From 600px it SHALL be a bordered card that hangs 16px past both edges, each label and its help at the start of its row and the control at the end; a multi-line text field SHALL take the card's width under its label.

#### Scenario: A phone
- **WHEN** a card of settings is shown in a 390px pane
- **THEN** its ground touches the pane's left and right edges and its help text is on that ground

#### Scenario: A wide pane
- **WHEN** the same card is shown in a 960px pane
- **THEN** it has a border and rounded corners, its box is 8px in from both sides of the pane, and each choice's box ends at the card's inner edge, on the trailing edge

### Requirement: A card holds more than fields
A card of settings SHALL also hold content that is not a field: a part with its own label and help, search as the first row of a list, and an empty state. Each SHALL sit on the card's ground with a line between it and its neighbours and start on the card's edge. While the pane that holds the card is narrower than 480px, each field's control SHALL sit under its label at the card's width, whatever the window's width.

#### Scenario: An empty list in a card
- **WHEN** a card's list has nothing to show
- **THEN** the empty message and its action are on the card's ground, not on the page

#### Scenario: A card beside a list
- **WHEN** a card is shown in a 320px pane beside a list in a 916px window
- **THEN** each choice and field is under its label and no wider than the card

### Requirement: A surface can be held dark
The package SHALL offer a surface that keeps the dark palette whatever the system's colour setting, for a screen that sits in a workspace with no light theme. The menus, sheets and confirmations opened from inside it SHALL be dark too. Parts outside it SHALL keep following the system.

#### Scenario: A light system
- **WHEN** the system colour setting is light and a page is inside a dark surface
- **THEN** the page, its cards, and the menu and confirmation it opens use the dark palette

#### Scenario: Beside the surface
- **WHEN** another page in the same window is outside the dark surface on a light system
- **THEN** it uses the light palette

### Requirement: Places show counts and views show which is chosen
A tab SHALL be able to show how many things its place holds, after its name. A button that switches between a few views of the same thing SHALL say which view is shown, to sight and to assistive technology. A menu SHALL be able to mark one item of a set as the chosen one, with a tick and its checked state, and SHALL start focus on that item.

#### Scenario: A counted tab
- **WHEN** a place holding 12 things is shown as a tab
- **THEN** the tab reads its name, then 12

#### Scenario: Two views
- **WHEN** Chat and Configure are two views and Configure is shown
- **THEN** the Configure button is pressed and the Chat button is not

#### Scenario: A chosen menu item
- **WHEN** a menu offering Chat and Configure opens while Chat is shown
- **THEN** Chat is checked, ends in a tick, and has focus

### Requirement: A long text area in a card is under its label
A field of several lines in a card SHALL sit under its label at the card's full width, at every width, whether or not it has help. In a narrow pane a one-line field with no help SHALL also sit under its label.

#### Scenario: Instructions with no help
- **WHEN** a card holds a field of several lines that has no help
- **THEN** its label is above the text area and the text area is as wide as the card

### Requirement: A row can end in a switch of its own
The package SHALL offer a switch that stands at the end of a row which also opens a page. Pressing the switch SHALL change it without opening the row, and pressing the rest of the row SHALL open it without changing the switch. The switch SHALL have a spoken name, SHALL be reachable and changeable from the keyboard, and SHALL be at least 44px tall under touch.

#### Scenario: Turning one item of a list off
- **WHEN** a user presses the switch at the end of a row that opens a page
- **THEN** the switch changes and the page does not open

#### Scenario: Opening the row
- **WHEN** a user presses the name on the same row
- **THEN** the page opens and the switch keeps its state

### Requirement: The headings of a list in a card line up with its columns
Column headings above rows in a card SHALL be as wide as the card. Where the rows end in a control of their own, the headings SHALL leave the same room for it, so each heading starts where its column starts.

#### Scenario: A list with a switch on every row
- **WHEN** a card 900px wide lists rows with two columns, a switch and a chevron
- **THEN** each heading starts within a pixel of the column under it

### Requirement: A banner can offer two ways out
A banner SHALL be able to offer a second action beside its first. Both SHALL be buttons with words, reachable from the keyboard, and the banner's text SHALL wrap before either button is cut off.

#### Scenario: A file changed on disk
- **WHEN** a banner says a file changed on disk while it had unsaved edits
- **THEN** it offers Reload from disk and Keep local edits as two buttons

### Requirement: A toast says when it left without Undo
A toast SHALL be able to tell its caller once that it has left without Undo being pressed: its time ran out, it was closed, another toast took its place, or its page went away. It SHALL NOT say so after Undo. The kitchen sink SHALL show a removal that is sent only then.

#### Scenario: Closing the toast
- **WHEN** a toast with Undo is closed
- **THEN** its caller is told once that the toast left

#### Scenario: Undo
- **WHEN** Undo is pressed
- **THEN** the caller's undo runs and it is never told that the toast left

### Requirement: The lost strip can add a detail, and a clock time is written one way
The lost strip SHALL accept one more sentence after "Reconnecting.", for the latest attempt's error. The package SHALL offer one function that writes a time of day as hours and minutes, and the strip's "since" SHALL be written with it. The kitchen sink SHALL show the strip with and without the detail.

#### Scenario: An attempt's error
- **WHEN** the lost strip is given the detail "The server did not answer."
- **THEN** it reads "Offline since 12:04. Reconnecting. The server did not answer."

### Requirement: The popup is a shared part
The package SHALL export the popup that menus and choices are built on: a panel joined to its button as one shape, and a titled sheet at the bottom under 600px. It SHALL hold focus while open, close on Escape or a press outside, and return focus to its button. The kitchen sink SHALL show it.

#### Scenario: A popup under a button
- **WHEN** a button opens a popup in a pane at least 600px wide
- **THEN** the popup is joined to the button with no gap, and Escape closes it and returns focus to the button

### Requirement: A choice in a dialog opens over the dialog
A choice inside a dialog SHALL open its options as every choice does, drawn over the dialog: joined to its box from 600px of window, a titled sheet with Close under 600px. Opening, using or closing the options SHALL NOT change the dialog's size or position.

#### Scenario: A choice in a dialog opens over it
- **WHEN** a dialog in a window at least 600px wide holds a choice and the user opens it
- **THEN** the options open joined to the choice's box, drawn over the dialog and outside its box
- **AND** the dialog's size and position are exactly what they were before the choice opened

#### Scenario: A choice in a dialog on a phone
- **WHEN** a dialog in a window narrower than 600px holds a choice and the user opens it
- **THEN** the options open as a titled sheet with Close over the dialog, and the dialog's size and position do not change

#### Scenario: Assistive technology reads the options
- **WHEN** a choice's options are open over a modal dialog
- **THEN** the options are in the accessibility tree as a listbox of options named after the choice

### Requirement: A popup opened from a dialog stacks on it
A popup opened from inside a dialog SHALL stack on the dialog rather than close it, and while it is open focus in it counts as focus inside the dialog. Escape, Close, Tab, a press outside the popup, or picking an option SHALL close only the popup, leave the dialog open, and return focus to the control that opened it. A press outside the popup SHALL NOT also reach what is under it.

#### Scenario: Closing a choice in a dialog leaves the dialog
- **WHEN** a choice's options are open over a dialog and the user presses Escape or Tab, or picks an option
- **THEN** the options close, the dialog is still open and unmoved, and focus is on the choice's box

#### Scenario: A press outside the options does not answer the dialog
- **WHEN** a choice's options are open over a dialog and the user presses on the dialog's confirming button
- **THEN** only the options close, the dialog is still open, and its action has not run

### Requirement: A launch page centres one column
The package SHALL offer a launch page for a place a person lands on before anything is open. A launch page SHALL be one column: a heading, then cards. From 600px of pane the column SHALL be at most 640px wide, border box included, centred in its pane, with a fixed space above it. Under 600px of pane the column SHALL be the pane. Text SHALL stay left-aligned within the column, and what the page says SHALL sit on a card's ground, never on the bare page.

#### Scenario: A launch page in a wide pane
- **WHEN** a launch page is shown in a pane 1440px wide
- **THEN** its column is 640px wide with the same space before and after it, and its heading and cards start on the column's edge

#### Scenario: A launch page on a phone
- **WHEN** a launch page is shown in a pane 390px wide
- **THEN** its marks start 16px in, its cards reach both edges, and nothing scrolls sideways

### Requirement: A launch page's starts are rows
Each start on a launch page SHALL be a row in a card with a mark, a name, an optional second line, and, where it has one, its shortcut drawn by the package's shortcut part at the row's end. A start that opens a page SHALL end in a right chevron, and a start that acts at once or opens a window SHALL end in no mark. A launch page SHALL have no filled button among its starts. A start's row SHALL be able to take focus when the page is shown and to be unavailable while a choice is being made.

#### Scenario: Every start is drawn the same
- **WHEN** the start chooser, Home with no tabs and an empty folder are each shown
- **THEN** each of their starts is a row on its card's ground, and none is a filled button

#### Scenario: A shortcut at a start's end
- **WHEN** Home with no tabs shows Search and an empty folder shows New terminal
- **THEN** both shortcuts are drawn by the same shared part at the end of their rows

### Requirement: A rounded card's corners belong to its edge parts
Where a rounded card's top or bottom edge is a part that draws a focus ring or a highlight (a row, also inside a list, the search, a field, a choice, or a part with its own label), that part SHALL take the card's corners on that edge, so its ring follows them. Everything inside a part SHALL keep its own corners: its top and bottom corners SHALL have the same radius wherever it sits in the card.

#### Scenario: Search on a card's top edge
- **WHEN** search is the first row of a rounded card
- **THEN** the search takes the card's top corners

#### Scenario: A list row on a card's bottom edge
- **WHEN** the last row of a list is the bottom of a rounded card
- **THEN** that row takes the card's bottom corners

#### Scenario: A switch in a card's last row
- **WHEN** a rounded card's last part is a switch row
- **THEN** the row takes the card's bottom corners, and the switch's bottom corners match its top corners

#### Scenario: A button in a card that holds only actions
- **WHEN** a rounded card holds only a part of actions with a button first
- **THEN** the button's top corners match its bottom corners

#### Scenario: A button at the end of a card's last row
- **WHEN** a rounded card's last row ends in a button
- **THEN** the button's bottom corners match its top corners

#### Scenario: Code at the end of a part with its own label
- **WHEN** a rounded card's last part has its own label and ends in code
- **THEN** the code's bottom corners match its top corners

### Requirement: Searching lives in the Command Bar

The rules SHALL include rule 64, "Search from the Command Bar", checked by review: finding a command, a place or what was said in a chat is done from the Command Bar, and a screen adds no search box of its own for what the Command Bar finds. Narrowing a list on screen, as in rules 29 and 36, stays with the list. The visual guide SHALL draw the rule, and the UI skill SHALL point a new search to it.

#### Scenario: Rules list rule 64

- **WHEN** the design-system rules and visual guide are read
- **THEN** they hold 64 rules, the last of which is "Search from the Command Bar", with a do, a don't and "Checked by: review"

### Requirement: A switch row changes from anywhere on it
The package SHALL offer a switch row: a setting's label, its optional detail and a switch drawn at the row's end, exposed as one switch control with the label as its spoken name, reachable and changeable from the keyboard. Pressing anywhere on the row, the drawn switch included, SHALL change the setting exactly once. A row that cannot be used SHALL NOT change from any press on it, and SHALL NOT show a pressable pointer over any part of it.

#### Scenario: Pressing the switch of a row that is on
- **WHEN** a user presses the switch drawn at the end of a switch row that is on
- **THEN** the setting turns off

#### Scenario: Pressing the switch of a row that is off
- **WHEN** a user presses the switch drawn at the end of a switch row that is off
- **THEN** the setting turns on

#### Scenario: Pressing the row's words
- **WHEN** a user presses a switch row's label or its detail
- **THEN** the setting changes exactly once

#### Scenario: Pressing the space between the words and the switch
- **WHEN** a user presses the blank space of a switch row between its words and its switch
- **THEN** the setting changes exactly once

#### Scenario: Pressing a switch row under touch
- **WHEN** a user taps the switch drawn at the end of a switch row in a window 390px wide with a touch pointer
- **THEN** the setting changes exactly once

#### Scenario: A row that cannot be used
- **WHEN** a user presses the switch drawn at the end of a switch row that cannot be used, or its label
- **THEN** the setting does not change and the pointer over the switch is not a pressable one

### Requirement: One trailing edge at every width
The trailing edge SHALL be measured as the leading edge is: 16px in from the right of the page under 600px and 24px from 600px, from the launch column on a launch page, inside the page's scroller. A page header's last control (a bare icon by its glyph), a group's summary, and the content of a card that ends a full row of a card grid SHALL end on it. A card's box SHALL hang past it as far as past the leading edge.

#### Scenario: Shared parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every header's last control, every group's summary and the content of each card that ends a full row of a card grid end 24px from the page's right edge

#### Scenario: Shared parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every header's last control, every group's summary and every card's content end 16px from the page's right edge

#### Scenario: A bare icon ends by its glyph
- **WHEN** a page header ends with an icon button that has no text
- **THEN** the icon's glyph ends on the trailing edge and its hit area reaches past it

#### Scenario: A row with fewer cards than columns
- **WHEN** a card grid at 1440px holds fewer cards than it has columns
- **THEN** no card is expected to reach the trailing edge, and every card still starts its row on the leading edge

#### Scenario: Sideways content and capped rows
- **WHEN** a row of tiles scrolls sideways, or a list's rows stop at their capped width
- **THEN** they are measured at the leading edge only

#### Scenario: A card hangs evenly
- **WHEN** a settings card or a card grid is shown at least 600px wide
- **THEN** its box reaches 16px past the leading edge and 16px past the trailing edge

#### Scenario: A part one pixel off is caught
- **WHEN** the kitchen sink is shown at 960px with its card grid, a header or a settings card moved one pixel
- **THEN** the trailing-edge measurement reports it
