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
Every page part SHALL start its visible content on the page edge: 16px when its page is under 600px wide and 24px from 600px. A label that follows a mark SHALL start 28px after the edge, whatever the mark. A bot or person header is the only part whose label starts later.

#### Scenario: Parts are measured on a phone
- **WHEN** every kitchen sink page is shown at 320px, 390px and 599px
- **THEN** every mark, heading and field text starts 16px in, and every label beside a mark starts 44px in

#### Scenario: Parts are measured on a wide page
- **WHEN** every kitchen sink page is shown at 600px, 960px and 1440px
- **THEN** every mark, heading and field text starts 24px in, and every label beside a mark starts 52px in

#### Scenario: Parts are measured on a launch page
- **WHEN** the kitchen sink's launch page is shown at 1440px
- **THEN** every mark and heading starts 24px from the pane's edge, and every label beside a mark starts 52px from it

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
Every menu, choice, dropdown or popover that a button opens SHALL be drawn by the package's popup, anchored to that button. Under 600px of window it SHALL open as a titled sheet at the bottom. From 600px of window it SHALL open joined to its button, as one fill and outline. Escape, Back, Close and pressing outside SHALL dismiss it and return focus to its button. A menu opened by right-click or long press opens at the pointer instead.

#### Scenario: Keyboard use
- **WHEN** a menu is open and the arrow keys, Home, End, Enter or a letter is pressed
- **THEN** focus moves among the options, and Enter chooses one and returns focus to the button

#### Scenario: Long choice
- **WHEN** a choice has more than seven options
- **THEN** its list has a search field, and Escape clears the search before it closes the list

#### Scenario: A right-click menu
- **WHEN** a row is right-clicked
- **THEN** its menu opens at the pointer, since no button opened it

#### Scenario: A header popover on a narrow window
- **WHEN** the notifications, connection or desktop button is pressed in a window under 600px wide
- **THEN** its panel opens as a titled sheet at the bottom, and closing it returns focus to the button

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
A confirmation SHALL name the thing and its loss, put the verb on its button, and place Cancel before the verb at the trailing edge. A confirmation MAY offer one further answer, which SHALL come before Cancel as a red text button; Escape and the backdrop SHALL still mean Cancel. It SHALL start focus on Cancel and keep focus inside it until dismissed.

#### Scenario: Confirmation opens from a menu
- **WHEN** a menu item opens a confirmation
- **THEN** the menu has closed, Cancel has focus, and Escape cancels it

#### Scenario: Order of the answers
- **WHEN** a confirmation is shown
- **THEN** its buttons are Cancel and then the verb, in that order, with Cancel focused

#### Scenario: A second answer
- **WHEN** a confirmation offers a second answer, such as Discard beside Save
- **THEN** its buttons are that answer, Cancel and then the verb, with Cancel focused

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
- **THEN** a dialog titled "Delete build.log?" opens with focus on Cancel and a "Delete" button after it

#### Scenario: Closing a busy terminal
- **WHEN** the user closes a terminal with a running process
- **THEN** a dialog titled "Close this terminal?" says the process ends, with Cancel and then a red "Close" button at its trailing edge

#### Scenario: Declining
- **WHEN** the user presses Cancel or Escape
- **THEN** nothing is deleted or closed and focus returns to where it was

### Requirement: Shared parts follow the system's light or dark setting
The shared parts SHALL take their colours from tokens with a light set and a dark set. A document or subtree that states an appearance SHALL use that set; one that states none SHALL follow the system's colour setting. In both, body text, secondary text, links and error text SHALL have at least 4.5:1 contrast on the page, row, overlay and selected grounds, and a field's line at least 3:1. Sizes, spacing and layers SHALL be the same in both.

#### Scenario: A light system
- **WHEN** the system colour setting is light and the document states no appearance
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A dark system
- **WHEN** the system colour setting is dark and the document states no appearance
- **THEN** shared pages, rows and overlays have dark grounds and light text

#### Scenario: A stated light appearance
- **WHEN** the document states a light appearance on a dark system
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A stated dark appearance
- **WHEN** the document states a dark appearance on a light system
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

### Requirement: A dialog outside a page lays out its form as a pane does

The design system SHALL offer a hand-built dialog's backdrop a way to have its
parts measure the backdrop as a page and the dialog's box as a pane. A card of
fields and choices in such a dialog SHALL look as it does in a pane of that width.

#### Scenario: A form card in a wide dialog

- **WHEN** a dialog narrower than 480px is shown over a page at least 600px wide
- **THEN** its fields and choices are bordered controls under their labels

### Requirement: A surface can be held dark
The package SHALL offer a surface that keeps the dark palette whatever the appearance, for content that is dark by nature. The menus, sheets and confirmations opened from inside it SHALL be dark too. Parts outside it SHALL keep following the appearance.

#### Scenario: A light system
- **WHEN** the appearance is light and a page is inside a dark surface
- **THEN** the page, its cards, and the menu and confirmation it opens use the dark palette

#### Scenario: Beside the surface
- **WHEN** another page in the same window is outside the dark surface and the appearance is light
- **THEN** it uses the light palette

### Requirement: Places show counts and views show which is chosen

A tab SHALL be able to show how many things its place holds, after its name. A button that switches between a few views of the same thing SHALL say which view is shown, to sight and to assistive technology. A view switch SHALL be one group of such buttons, labelled with what it arranges. A menu SHALL be able to mark one item of a set as the chosen one, with a tick and its checked state, and SHALL start focus on that item.

#### Scenario: A counted tab
- **WHEN** a place holding 12 things is shown as a tab
- **THEN** the tab reads its name, then 12

#### Scenario: Two views
- **WHEN** Chat and Configure are two views and Configure is shown
- **THEN** the Configure button is pressed and the Chat button is not

#### Scenario: A chosen menu item
- **WHEN** a menu offering Chat and Configure opens while Chat is shown
- **THEN** Chat is checked, ends in a tick, and has focus

#### Scenario: A view switch
- **WHEN** a view switch labelled View offers Grid and List and Grid is shown
- **THEN** assistive technology reads a View group with Grid pressed and List not pressed

### Requirement: A long text area in a card is under its label
A field of several lines in a card SHALL sit under its label at the card's full width, at every width, whether or not it has help. In a narrow pane a one-line field with no help SHALL also sit under its label.

#### Scenario: Instructions with no help
- **WHEN** a card holds a field of several lines that has no help
- **THEN** its label is above the text area and the text area is as wide as the card

### Requirement: A field in a card is the same box as a choice
In the light palette, a text, number or multi-line field in a card SHALL, at rest, have the same ground, line and corners as a choice's box, at every pane width. In the dark palette, including on a surface held dark, it SHALL have the dark page's ground with a choice's line and corners. The shared field style SHALL decide this, and no page SHALL set the ground of a field in a card itself.

#### Scenario: Settings on a light system
- **WHEN** a Settings page with choices, number fields, text fields and multi-line fields is shown in the light palette in a pane at least 600px wide
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: Settings on a light phone
- **WHEN** the same page is shown in a pane narrower than 600px in the light palette
- **THEN** each field is a white box with the border and corner radius a choice's box has in a wide pane

#### Scenario: A narrow pane in a wide page
- **WHEN** a card with choices and fields is shown in the light palette in a pane under 480px wide beside a list
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: A page held dark on a light system
- **WHEN** New automation is shown in the workspace with the Dark appearance on a light system
- **THEN** its fields have the dark page's ground, with the border and corner radius of a choice's box in the dark palette

#### Scenario: A dark system
- **WHEN** a card of settings is shown in the dark palette, in a wide or a phone pane
- **THEN** its fields have the dark page's ground, with the same border and corner radius as a choice's box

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

### Requirement: A banner can open what it tells of
A banner SHALL be able to open what it tells of when it is pressed. The whole band SHALL be the target, for pointer and keyboard, and SHALL show focus. It SHALL NOT be a live region unless its caller asks for that. The kitchen sink SHALL show it.

#### Scenario: Pressing beside the words
- **WHEN** a user presses the band away from its title, or focuses it and presses Enter
- **THEN** what it tells of opens

#### Scenario: Changing words
- **WHEN** a banner that opens something is given no role
- **THEN** it is not a live region, while a banner that opens nothing is still a status

### Requirement: A banner that opens something is one line across its page
A banner that opens something SHALL span its page from edge to edge with square corners at every width. It SHALL be one line as tall as a one-line row for the pointer in use. A title that does not fit SHALL be cut with an ellipsis and stay whole in the accessible name. It SHALL end in a right chevron on the right ruler.

#### Scenario: A wide page
- **WHEN** such a banner is shown on a page 1280px wide with a mouse
- **THEN** its ground reaches both edges, its mark starts 24px and its title 52px from the left edge, its chevron ends 24px from the right edge, and it is 36px tall

#### Scenario: A phone
- **WHEN** such a banner is shown on a page 390px wide under touch
- **THEN** its ground reaches both edges, its mark starts 16px and its title 44px from the left edge, its chevron ends 16px from the right edge, and it is 48px tall

#### Scenario: No mark
- **WHEN** such a banner has no mark
- **THEN** its title starts on the left ruler

#### Scenario: A long title
- **WHEN** the title is longer than the band
- **THEN** it is cut on one line, the page does not scroll sideways, and the button's name is the whole title

### Requirement: A banner that opens something can be dismissed
A banner that opens something SHALL be able to carry a Dismiss control before its chevron, reached from the keyboard after the band. Pressing Dismiss SHALL NOT open what the banner tells of.

#### Scenario: Dismissing
- **WHEN** a user presses Dismiss on such a banner
- **THEN** its caller is told it was dismissed and nothing opens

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
The package SHALL export the popup that menus, choices and every other button-anchored popover are built on: a panel joined to its button as one shape, and a titled sheet at the bottom under 600px of window. It SHALL hold any content, not only menu items. It SHALL hold focus while open, close on Escape or a press outside, and return focus to its button. The kitchen sink SHALL show it.

#### Scenario: A popup under a button
- **WHEN** a button opens a popup in a window at least 600px wide
- **THEN** the popup is joined to the button with no gap, and Escape closes it and returns focus to the button

#### Scenario: A popup holding a card
- **WHEN** a button opens a popover that holds a card, a list with its own buttons, or a form rather than menu items
- **THEN** it is the same joined popup, and its content keeps its own controls

#### Scenario: A popup follows its button into another window
- **WHEN** a panel has been moved into another window and a button in it opens a popup
- **THEN** the popup opens in that window, joined to the button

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

### Requirement: A launch page is one column
The package SHALL offer a launch page for a place a person lands on before anything is open. A launch page SHALL be one column: a heading, then cards. The column SHALL be as wide as its pane at every width, with a fixed space above it from 600px of pane. Text SHALL stay left-aligned within the column, and what the page says SHALL sit on a card's ground, never on the bare page.

#### Scenario: A launch page in a wide pane
- **WHEN** a launch page is shown in a pane 1440px wide
- **THEN** its column is 1440px wide, and its heading and cards start on the page edge and its cards end on the pane's trailing edge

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
- **THEN** rule 64 is "Search from the Command Bar", with a do, a don't and "Checked by: review"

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

### Requirement: Content ends on one trailing edge
The trailing edge SHALL be measured as the leading edge is: 16px in from the right of the page under 600px and 24px from 600px, inside the page's scroller. A page header's last control (a bare icon by its glyph), a group's summary, and the content of a card that ends a full row of a card grid SHALL end on it. A card's box SHALL hang past it as far as past the leading edge.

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

#### Scenario: Sideways content
- **WHEN** a row of tiles scrolls sideways
- **THEN** it is measured at the leading edge only

#### Scenario: Rows end on the edge
- **WHEN** a list, search, code, a form or prose is shown in a pane 1440px wide
- **THEN** its content ends on the trailing edge, as it starts on the leading edge

#### Scenario: A card hangs evenly
- **WHEN** a settings card or a card grid is shown at least 600px wide
- **THEN** its box reaches 16px past the leading edge and 16px past the trailing edge

#### Scenario: A part one pixel off is caught
- **WHEN** the kitchen sink is shown at 960px with its card grid, a header or a settings card moved one pixel
- **THEN** the trailing-edge measurement reports it

### Requirement: A dialog's buttons end on its verb
A dialog is a content-sized overlay with a backdrop that holds focus until it is answered or dismissed. Its buttons SHALL sit together at the trailing edge of the dialog's content, at every width. The action SHALL be the last button: the dialog's primary or filled danger button, the one the dialog exists to offer. The way back (such as Cancel, Later or Deny) SHALL come immediately before it. Any other buttons SHALL come before the way back, in the order they had. A dialog with a single button SHALL put it at the trailing edge. A dialog's buttons SHALL keep their own width, and when they do not fit on one line they SHALL wrap onto further lines that also end at the trailing edge, with the action still last. A page, form, card, row or banner that is not a dialog, and a strip docked inside a pane with no backdrop, SHALL keep its primary button first, on the ruler.

#### Scenario: A confirmation in a wide window
- **WHEN** a confirmation opens in a window at least 600px wide
- **THEN** Cancel sits immediately before the verb, the verb is the last button, and the verb's trailing edge lines up with the trailing edge of the dialog's content box

#### Scenario: A confirmation on a phone
- **WHEN** a confirmation opens as a sheet in a window under 600px wide
- **THEN** Cancel comes first, the verb comes last, and the pair sits at the sheet's trailing edge

#### Scenario: A product dialog with its own form
- **WHEN** a product dialog asks for input and offers Cancel and a primary action
- **THEN** Cancel comes first and the primary action is the last button, at the trailing edge

#### Scenario: A dialog with three buttons
- **WHEN** the update dialog offers Restart to update, Later and Open release page
- **THEN** they read Open release page, Later, Restart to update, at the trailing edge

#### Scenario: Long labels on a phone
- **WHEN** a dialog's buttons are too wide for one line of a 390px sheet
- **THEN** they wrap, every line ends at the sheet's trailing content edge, and the action is still the last button

#### Scenario: A notice with one button
- **WHEN** the missed runs notice opens with only Dismiss
- **THEN** Dismiss sits at the trailing edge

#### Scenario: A strip with no backdrop
- **WHEN** an app window shows its send strip with Don't send and Send
- **THEN** the strip is not a dialog and its buttons keep their page order

#### Scenario: A form on a page
- **WHEN** a form on a page offers Save and Cancel
- **THEN** Save comes first and starts on the ruler

### Requirement: A button's panel bleeds into it, with no caret
From 600px of window, a panel opened from a button SHALL meet the button's edge with no gap, continue one side of the button, and square the button's joined corners, the button taking the panel's fill. It SHALL NOT draw a caret, arrow or pointer at its button, and SHALL NOT float apart from it. When it does not fit below, it SHALL open above, joined at the button's top edge.

#### Scenario: A popover from a header button bleeds into it
- **WHEN** the notifications, connection or desktop button in the window header is pressed in a window at least 600px wide
- **THEN** its panel's top edge is on the button's bottom edge, one side is in line with one side of the button, the button's lower corners are square, and no caret or arrow is drawn

#### Scenario: A ⋯ menu bleeds into its button
- **WHEN** the ⋯ button of a folder row or of the workflow panel is pressed in a window at least 600px wide
- **THEN** its menu opens joined to that button with no gap and no caret, not at the point that was clicked

#### Scenario: A menu near the bottom opens upwards, still joined
- **WHEN** a button near the bottom of the window opens a menu that does not fit below it
- **THEN** the menu opens above, its bottom edge on the button's top edge, and the button's upper corners are square

#### Scenario: Every open button is joined
- **WHEN** any button that opens a panel has it open in a window at least 600px wide
- **THEN** the button is marked joined to that panel

### Requirement: The rules forbid carets and checks enforce it
The design rules, the visual guide and the agent skill SHALL state that a panel opened from a button bleeds into it, is built on the shared popup, and never uses a caret or arrow pointing at it. The design system's rules test SHALL fail when a product stylesheet gives a `::before` or `::after` a caret's shape, and the end-to-end suite SHALL check that each button-opened panel it opens is joined to its button.

#### Scenario: A caret is caught
- **WHEN** a product stylesheet adds a `::before` or `::after` rotated 45 degrees or drawn as a border triangle on a menu, popover, dropdown or open-state selector
- **THEN** the rules test fails and names the file and selector

#### Scenario: A detached panel is caught
- **WHEN** an end-to-end test opens a panel from a button and the panel floats apart from it or the button is not marked joined
- **THEN** the test fails, naming the panel

### Requirement: One popup at a time, unless opened from inside one
Only one popup SHALL be open at a time, except that a popup opened from a button inside an open popup stacks on it. Escape and a press outside SHALL close the topmost first. A menu the operating system draws, such as the native application menu, is outside the package.

#### Scenario: A menu inside a popover
- **WHEN** a popover is open and a button inside it opens a menu
- **THEN** the menu opens joined to that button with the popover still open, and Escape closes the menu first and then the popover

#### Scenario: Another button's popup replaces the open one
- **WHEN** a popup is open and a button outside it opens another
- **THEN** the first closes and only the second is open

### Requirement: A popup holding a panel keeps the keyboard in the panel
A popup holding a panel rather than menu items SHALL keep Tab and Shift+Tab inside the panel, cycling among its controls, and SHALL let shortcut chords with Ctrl, Alt or Meta reach the window.

#### Scenario: Tab inside a card
- **WHEN** a popover holding several buttons is open and Tab is pressed on its last control
- **THEN** focus moves to its first control and the popover stays open

#### Scenario: A shortcut while a popover is open
- **WHEN** a popover is open and a window shortcut with Ctrl, Alt or Meta is pressed
- **THEN** the window's shortcut runs

### Requirement: A pinned notice is flush and its words lead
A notice pinned over a scrolling list SHALL sit flush against the top of the list's visible area, with no gap through which the list shows above it, and SHALL span the list's full width at every scroll position and width. When the notice leads to one place, the notice's own words SHALL be its control, and it SHALL NOT carry a separate Open button. An action that only repeats one in the page's menu SHALL NOT be shown beside it.

#### Scenario: Scrolled part way
- **WHEN** a list with a pinned notice is scrolled part way down
- **THEN** the notice's top edge meets the top of the list's visible area and no list content shows above it

#### Scenario: A notice that leads somewhere
- **WHEN** a pinned notice says what is waiting and pressing it would show that
- **THEN** its words are the one button, and no Open or second action sits beside them

### Requirement: Collection parts are shared

The design system SHALL provide the parts collection pages are built from, each with a kitchen sink entry:

- a **search toggle**: the bare Search button for a page header, opened also by `/`;
- a **filter panel**: a button named Filter, saying how many choices are on, that opens a panel joined to it of named groups of counted choices;
- a **display panel**: a button named Display that opens a panel joined to it, Layout first;
- a **view switch** of pressed-or-not buttons, each with a word and an icon, for Layout;
- a **collection bar**: a card under the header holding the open search and a removable chip for each filter that is on;
- a **collection count** for a page header: how many, then what needs the user as an alert button;
- a **group heading**;
- a **card grid**;
- a **collection card**.

A collection bar with no open search and no filter on SHALL NOT be drawn.

#### Scenario: View switch states
- **WHEN** the kitchen sink shows a view switch offering Grid and List with List shown
- **THEN** List is pressed, Grid is not, and each button has a word and an icon

#### Scenario: Collection bar on the edge
- **WHEN** a collection bar with its search open and one chip is drawn in a pane 960 pixels wide
- **THEN** the search icon and the first chip start on the 24 pixel edge, and the search text starts on the label line 28 pixels later

#### Scenario: Nothing to show
- **WHEN** a collection bar has no open search and no chips
- **THEN** nothing is drawn

#### Scenario: Filter says how many are on
- **WHEN** two choices are on in a filter panel
- **THEN** its button reads Filter, then 2

### Requirement: Collection header alerts have an independent target

A collection header alert SHALL have a distinct button with a target of at least 44 by 44 pixels with touch and 32 by 32 pixels with a mouse. Its text SHALL meet 4.5:1 contrast in light and dark. The title, count and alert SHALL have room before the actions.

#### Scenario: A phone shows the Bots header

- **WHEN** the Bots collection example is shown at 320 or 390 pixels with touch
- **THEN** Bots, the count and the alert are legible on the same row as New bot and More
- **AND** a tap at the center of the alert activates it once and adds a Needs you chip while Filter stays closed

#### Scenario: The alert works with a keyboard

- **WHEN** the alert has keyboard focus in the Bots collection example
- **THEN** Enter or Space activates it and adds the Needs you chip

#### Scenario: A wide touch header with filtering active

- **WHEN** the Bots header is 600 pixels wide with touch and a filter active
- **THEN** its alert retains a 44 by 44 pixel target and the title, count and wide-page actions fit with the active Filter badge

### Requirement: The Bots collection example adapts its header actions

Below 600 pixels of page width the Bots collection example SHALL show icon buttons named New bot and More. More SHALL list Search, Filter and Display in the shared popup. Choosing Filter or Display SHALL replace the list with its controls. Search SHALL open and focus the collection search and remain available with the slash shortcut. From 600 pixels the header SHALL show Search, Filter, Display and labeled New bot directly.

#### Scenario: Commands in one phone sheet

- **WHEN** a reader opens More by touch or keyboard in the Bots collection example on a phone
- **THEN** the titled sheet has Close and lists Search, Filter and Display
- **AND** selecting Filter or Display replaces the sheet content with the chosen controls without stacking another sheet
- **AND** Escape dismisses the sheet and returns keyboard focus to More

#### Scenario: Search opens from the sheet

- **WHEN** a reader selects Search from More
- **THEN** the sheet closes and the collection search field receives focus
- **AND** Close search clears the query and returns focus to More

#### Scenario: More in a narrow desktop pane

- **WHEN** a reader opens More in a narrow Bots pane inside a window at least 600 pixels wide
- **THEN** the popup joins the More button

#### Scenario: A wide Bots header

- **WHEN** the Bots collection example is shown on a wide page with a mouse
- **THEN** Search, Filter, Display and labeled New bot are directly available
- **AND** the alert beside the title and count has a target of at least 32 by 32 pixels

### Requirement: The card grid never scrolls sideways

The card grid SHALL fill its pane's width with cards of at least 280 pixels. When the pane is narrower than that, it SHALL show one card as wide as the pane. It SHALL never make the page scroll sideways.

#### Scenario: A 320 pixel window
- **WHEN** a card grid is drawn on a 320 pixel wide window
- **THEN** each card is as wide as the pane and nothing scrolls sideways

### Requirement: A collection card keeps its own controls apart

A collection card SHALL show its mark, title, detail lines and status in words, and MAY end in controls of its own. When the card has a press, pressing its title SHALL activate it. Pressing one of its own controls SHALL NOT activate the card.

#### Scenario: A switch on a card
- **WHEN** a user turns off a card's own switch
- **THEN** the switch changes and the card's press does not happen

### Requirement: A menu can grow out of any button, and a long one searches

The package SHALL export `Menu`, the menu `MenuButton` opens, taking the button it grows out of as an anchor, so a button the package did not draw opens the same joined menu. A menu item MAY carry its own mark in the icon slot and a group. A menu of more than seven items SHALL start with a search field that matches anywhere in an item's label, detail or group, and SHALL show its group headings. The kitchen sink SHALL show a long menu and a menu from a plain button.

#### Scenario: A menu from a plain button

- **WHEN** a `Menu` is opened with an anchor to a plain button in a window at least 600px wide
- **THEN** it is joined to that button as one shape, and the button is marked joined

#### Scenario: A short menu

- **WHEN** a menu has seven items
- **THEN** it has no search field

#### Scenario: A long menu

- **WHEN** a menu has eight items and the user types part of one's label or detail
- **THEN** only matching items show, under their group headings, and Escape clears the search before a second Escape closes the menu

#### Scenario: Keys in a long menu

- **WHEN** the search field has focus and the user presses ArrowDown, or Enter
- **THEN** ArrowDown moves to the first item and ArrowUp from it returns to the field, and Enter chooses the first usable match

#### Scenario: Nothing matches

- **WHEN** what is typed matches no item
- **THEN** the menu says "Nothing matches."

### Requirement: Context menus are built one way
A context menu opened at the pointer SHALL list its destructive items last, after one line, in whatever order its caller gives them, and SHALL keep the caller's order otherwise. It SHALL NOT draw a line first, last, next to another line, or between destructive items. When any item has an icon, every item SHALL keep the same icon slot, so labels line up; when none has, there SHALL be no slot. An item's keyboard shortcut SHALL sit at the end of its row. An item that does nothing but open another menu SHALL end in a mark pointing to the right and SHALL be announced as opening a menu, unless its label ends in an ellipsis because it asks something before it acts.

#### Scenario: A destructive item given in the middle
- **WHEN** a menu is given Rename, a destructive Delete, a line and Copy path
- **THEN** it shows Rename, a line, Copy path, a line and Delete, in that order

#### Scenario: Several destructive items
- **WHEN** a menu is given two destructive items with other items or lines between them
- **THEN** both are last, in the order given, with one line above the first and none between them

#### Scenario: Only destructive items
- **WHEN** every item of a menu is destructive
- **THEN** no line is drawn

#### Scenario: Stray lines
- **WHEN** a menu is given a line first, a line last, or two lines together
- **THEN** it draws no line first or last, and one line where there were two

#### Scenario: Some items have icons
- **WHEN** one item of a menu has an icon and another has none
- **THEN** both labels start at the same horizontal position

#### Scenario: No item has an icon
- **WHEN** no item of a menu has an icon
- **THEN** labels start at the row's edge, with no empty slot

#### Scenario: An item with a shortcut
- **WHEN** an item has a keyboard shortcut
- **THEN** the shortcut is drawn at the end of its row, after the label

#### Scenario: An item that opens another menu
- **WHEN** a menu holds an item that opens another menu
- **THEN** that item ends in a mark pointing to the right, and assistive technology is told it opens a menu

### Requirement: One notification row

Every notification on every surface SHALL be drawn by the package's one notification row. Rows SHALL share one height for one pointer, the two-line row height, whatever their category or text. The first line SHALL hold the headline and the age, and the second the source and any message. Each SHALL stay on one line and end in an ellipsis where it is cut.

#### Scenario: A long message and a short one

- **WHEN** a list holds a bot message of 280 characters and an agent-finished notification
- **THEN** both rows have the same height

#### Scenario: Touch and mouse

- **WHEN** the same list is shown for a mouse and then for touch
- **THEN** its rows are 52px and then 60px tall

### Requirement: Reading a cut notification

A notification row whose headline or second line is cut SHALL offer **Show all text** in its **More** menu, and **Show less** once shown. A row with actions of its own SHALL hold them in the same menu. A row with neither SHALL carry no **More**. Closing the menu SHALL leave the list it is in open.

#### Scenario: Reading the whole message

- **WHEN** a user chooses **Show all text** on a cut row
- **THEN** that row shows its whole message, the other rows keep their height, and the list stays open

#### Scenario: Cutting it again

- **WHEN** a user chooses **Show less** on a row that shows all its text
- **THEN** the row returns to the shared height

#### Scenario: A new message in an open row

- **WHEN** a bot posts again while its row shows all of the last message
- **THEN** the row shows the new message cut, at the shared height

#### Scenario: Closing only the menu

- **WHEN** **More** is open on a phone's notifications sheet and the user presses Escape
- **THEN** the menu closes and the sheet stays open

#### Scenario: Nothing more to show

- **WHEN** a row's text fits and it has no actions of its own
- **THEN** it carries no **More**

### Requirement: Notification categories

Every notification row SHALL carry exactly one category, drawn as a small icon in the mark slot: agent, bot, terminal, run, update, file, info, success, warning or error. Each category SHALL have its own icon. The icon's colour SHALL say the outcome: finished well, needs the user or failed, warning, news, or neutral. A screen reader SHALL hear the category and, where the category does not say it, the outcome, so that neither icon nor colour is the only way to learn them. A row SHALL NOT be drawable without a category.

#### Scenario: Two outcomes of one category

- **WHEN** one agent has finished and another is waiting
- **THEN** both rows show the agent icon, the first in the finished colour and the second in the needs-you colour

#### Scenario: Read aloud

- **WHEN** a screen reader reads a warning notification
- **THEN** it says that the notification is a warning

#### Scenario: A failed run read aloud

- **WHEN** a screen reader reads a run that failed
- **THEN** it says both that it is a run and that it failed

### Requirement: Notifications have a written rule

The rules SHALL include rule 65, "Give every notification one shape and one category", checked by test, with a do and a don't. It SHALL list each category, its icon and when to use it. The visual guide SHALL draw it and the UI skill SHALL point a new notification to it.

#### Scenario: Reading the rules

- **WHEN** the design-system rules and visual guide are read
- **THEN** both hold rule 65 with the same title, and it lists every category the component accepts

### Requirement: A choice that cannot be used keeps its reason readable
A shared choice SHALL be able to be off for a stated reason. Its label and box SHALL then be dimmed and it SHALL NOT open. The reason SHALL take the place of its help, at the contrast help has, and SHALL describe the choice to assistive technology. It SHALL NOT be drawn or announced as an error: no error colour, error border, invalid state or alert.

#### Scenario: Off for a reason
- **WHEN** a choice is off for a reason in a card, in a wide or a phone pane, in the light or the dark palette
- **THEN** its label and box are dimmed, its reason has the colour of help, and its box has the border of a choice that is not invalid
- **AND** pressing it opens nothing

#### Scenario: Off for a reason while an error is also given
- **WHEN** a choice is given both a reason it is off and an error
- **THEN** it shows the reason and is not marked invalid

#### Scenario: Off for a moment
- **WHEN** a choice is off with no reason given
- **THEN** it is dimmed, does not open and keeps its help

#### Scenario: Turned off while open
- **WHEN** a choice becomes off while its options are showing
- **THEN** they close

#### Scenario: A choice that can be used and has an error
- **WHEN** a choice that is not off is given an error
- **THEN** it keeps the error colour, the error border, the invalid state and the alert

### Requirement: A field's note can hold the action that goes with it
The note under a shared field or choice SHALL be able to hold one action beside its words. The action SHALL stay usable while the choice is off, SHALL wrap under the words when they do not share a line, and SHALL NOT be part of the control's spoken description.

#### Scenario: An action beside the help of a field
- **WHEN** a field or a choice that can be used has help and an action
- **THEN** the action is in the note with the help

#### Scenario: A narrow pane
- **WHEN** a note's words and its action do not fit on one line
- **THEN** the action goes under the words, on their left edge, and nothing scrolls sideways

#### Scenario: The action is working
- **WHEN** the action's work is running and it is pressed again
- **THEN** it keeps its label and does not run twice

#### Scenario: The fix beside the reason
- **WHEN** the note of a choice that is off holds an action
- **THEN** the action is in the same note as the reason, can be pressed and reached from the keyboard, and is not part of the choice's spoken description

### Requirement: Interface text uses one spelling of colour

Text Terminay shows a user SHALL spell the word "colour", in labels, descriptions, options, and messages. Search SHALL find a command or a setting by either spelling. Identifiers, style properties, protocol fields, and tool parameters are not interface text.

#### Scenario: Theme settings

- **WHEN** a user opens Theme in Settings
- **THEN** every label, description, and option spells it "colour"

#### Scenario: Searching with the other spelling

- **WHEN** a user types "color" into the Command bar
- **THEN** **Edit active tab** is found

#### Scenario: Searching Settings with the other spelling

- **WHEN** a user types "text color" into the Settings search
- **THEN** the Theme settings that mention text colour are found

### Requirement: A tile grid has no holes

The shared tile grid SHALL place small tiles (one cell), wide tiles (two columns) and tall tiles (two rows) in the order given, left to right and top to bottom, in as many equal columns of at least 260px as its own width holds. Every cell of every row, the last included, SHALL be covered by exactly one tile: a tile SHALL grow into cells that no later tile takes, and no later tile SHALL be placed before an earlier one. With one column a wide tile SHALL take that column and a tall tile SHALL keep its two rows. The number of columns SHALL settle when a scrollbar comes or goes with a column.

#### Scenario: Two wide tiles in three columns

- **WHEN** a wide tile is followed by another wide tile in a grid three columns wide
- **THEN** the first covers all three columns and the second starts the next row

#### Scenario: Cells beside a tall tile

- **WHEN** a small, a tall and a small tile are followed by a wide tile in a grid three columns wide
- **THEN** both small tiles grow down to two rows, as high as the tall one, and the wide tile starts below them

#### Scenario: A tall tile at the end of its row

- **WHEN** a small and a tall tile are followed by a wide tile in a grid three columns wide
- **THEN** the tall tile covers two columns over both its rows, the small tile grows down beside it, and the wide tile starts below them

#### Scenario: The last row

- **WHEN** the last row holds two small tiles in a grid three columns wide
- **THEN** the second covers two columns

#### Scenario: The pane narrows

- **WHEN** the pane holding the grid narrows until fewer columns fit
- **THEN** the tiles are placed again for that many columns, in the same order, with no empty cell and nothing scrolling sideways

### Requirement: A tile's actions share their lines

The buttons of the shared tile actions SHALL stand on one line when they fit. When they do not, they SHALL take as few lines as they can, broken so that the lines are as even in width as possible. They SHALL start on the tile's content edge, stand 8px apart and SHALL NOT scroll sideways.

#### Scenario: Five buttons that fit

- **WHEN** five buttons are in a tile wide enough for all of them
- **THEN** they stand on one line

#### Scenario: Five buttons that almost fit

- **WHEN** five buttons of similar width are in a tile with room for four of them on a line
- **THEN** they stand on two lines, and the last holds more than one

### Requirement: The rules say a grid of mixed tiles has no holes

Rule 23 and its drawn guide SHALL say that a grid of tiles of mixed sizes has no holes and that cards of one size keep their width on a short last row, and the agents' skill SHALL name the shared parts for each.

#### Scenario: An agent adds a grid of tiles

- **WHEN** an agent reads rule 23 and the skill before drawing tiles of mixed sizes
- **THEN** they say to leave no holes and name the shared tile grid

### Requirement: Content fills its pane
No surface SHALL cap a width. Content SHALL fill the pane it is in, at every width and on every device. Source SHALL NOT use `max-width`, `max-inline-size`, a maximum-width utility class, or a width written with `min()`, `clamp()` or `fit-content()` around a length. A layout that depends on width SHALL be written as a range query, such as `(width <= 599px)`. The rules, the skill and the kitchen sink SHALL state this as one plain rule with no exception.

#### Scenario: A form in a wide pane
- **WHEN** a page with a form, prose, a list, search and code is shown in a pane 1440px wide
- **THEN** each ends on the pane's trailing edge

#### Scenario: A bot's checklist and progress in a wide chat
- **WHEN** a bot's message holds a checklist and a progress bar in a chat 1280px wide
- **THEN** both are as wide as the message

#### Scenario: A picture wider than its pane
- **WHEN** a picture wider than its pane is shown in a message, a document or a pull request
- **THEN** it is drawn as wide as the pane with its proportions kept, and a smaller picture keeps its own size

#### Scenario: A dialog wider than its window
- **WHEN** a dialog, a menu or a toast is open in a window narrower than its own width
- **THEN** it shrinks to the window and nothing scrolls sideways

#### Scenario: A tab name longer than its strip
- **WHEN** a terminal's, a Home tab's or a project's name is longer than the tab strip it is in
- **THEN** the name is cut before its tab's close button, which stays inside the strip

#### Scenario: A cap is written
- **WHEN** a source or test file of the app, its hosts' pages, the design system or the kitchen sink caps a width, as `max-width`, as `width: min(640px, 100%)`, as an inline style or as a utility class
- **THEN** the check names the file, the line and what it found, and fails
