# Layout

Edges, rows, headers and fields. These hold at every width.

## 1. Hold one left edge at every width

The edge is 16px on a phone and 24px from 600px up. It never depends on the component.

On a launch page (rule 20) the edge is measured from its column, not from the pane.

- **Do:** Phone: **One edge at 16px.** Wide: **One edge at 24px.** The first tab starts on it too.
- **Don't:** Phone: **Four left edges:** 20, 24, 30 and 39px. Wide: **The same four edges,** and a card stretched across the page.
- **Checked by:** test

## 2. Use one design on every device

iPhone, Android, Mac, Windows and Linux get the same parts. Only width and pointer change how they are arranged.

The device supplies its keyboard, safe areas, text size and Back gesture.

Colour follows the same rule. The workspace, and every screen opened inside it, has one dark page colour at every width. Settings and the windows that stand on their own follow the device's light or dark setting.

- **Do:** **One set of rows and controls,** arranged for the space.
- **Don't:** **A version per platform.** They drift apart, and every fix is made twice.
- **Checked by:** component

## 3. Put everything on the ruler

The visible edge counts: the glyph of an icon, the side of an avatar or dot, the first letter of text, including text inside a field.

The right side has a ruler too, the same distance in. A header's last action, a group's summary, a card's status and a row's chevron or switch all end on it. A card's box hangs past both rulers by the same amount, so its words start on the left one and end on the right one.

On a launch page the ruler is its column's edge.

- **Do:** Phone: **Every mark and heading starts at 16px,** and every last action ends 16px from the right. Wide: **Every mark and heading starts at 24px,** and every last action ends 24px from the right.
- **Don't:** **Each block picks its own inset,** so dots, icons and headings drift apart, and a card's status stops short of the button above it while its box runs past.
- **Checked by:** test

## 4. Keep labels on one line, below the name

Dots and icons are the same kind of mark: both sit in a 20px slot, and every label starts 8px after it.

An exception is a header that names a bot or person. Its avatar is 28px because recognising who this is matters more, and its left side stays on the ruler.

- **Do:** Phone: **Marks at 16px, labels at 44px,** and a 28px avatar above. Wide: **Marks at 24px, labels at 52px,** and a 28px avatar above.
- **Don't:** **Three label lines.** A narrow dot pulls one in, a wide slot pushes one out, and the avatar is too small to read.
- **Checked by:** test

## 5. Hang row backgrounds outside the ruler

Text stays on the ruler and its background reaches past it. On a phone the background runs to both screen edges, with no radius or outline.

From 600px it hangs 12px out with a 6px radius, and shows only for hover and selection.

- **Do:** Phone: **32px goes to margin.** The whole width is the target. Wide: **Browse files is hovered.** Its text has not moved.
- **Don't:** Phone: **82px of each line is lost** to margin, outline and padding. Wide: **Boxes push text off the ruler** and stretch across the page for three words.
- **Checked by:** component

## 6. Size the row to its lines and pointer

For touch, one line is 48px and two lines are 60px. For a mouse, they are 36px and 52px.

Heights are minimums. The pointer decides, so a wide touchscreen keeps the taller rows: turn on Touch to see it.

- **Do:** Phone: **48px rows, 60px only for two lines.** Wide: **36px rows, 52px only for two lines.**
- **Don't:** Phone: **60px for a single word.** Wide: **Phone rows on a desktop.** Five words take 300px.
- **Checked by:** component

## 7. Say the status in words

A dot helps scanning, but it never carries the status alone. The words say what happened and when.

- **Do:** **Status and time in words.** The dot repeats it.
- **Don't:** **Three colours to decode.** Nothing says when each one ran.
- **Checked by:** component

## 8. Give each trailing mark one meaning

- **Right chevron:** opens a page.
- **Down chevron:** opens choices, in a sheet or a menu. From 600px it sits in a box.
- **Switch:** changes now. With a chevron, the rest of the row opens a page.
- **No mark:** the row is not a link, or a pane beside it shows the result.

- **Do:** **The mark says what a press will do.**
- **Don't:** **Four identical marks:** one opens a page, two open choices, and one does nothing.
- **Checked by:** component

## 9. Show what cannot be used, and why

Dim the icon and title. Keep the reason at full contrast, and say how to fix it. Never put the reason only in a tooltip.

- **Do:** **Only Browse files is ready,** and the other rows say what to do.
- **Don't:** **The machine is stopped,** but two rows look ready. The third fades its own explanation.
- **Checked by:** review

## 10. Put the list beside its detail when it fits

Below 600px show one level at a time. From 600px the list and its detail sit side by side, with the places as tabs above. Never a third pane.

Dragging the window narrower keeps your place.

- **Do:** Phone: **Try it:** press a memory, then use the back link. Wide: **Try it:** press a memory. The list stays beside it.
- **Don't:** Phone: **Two panes squeezed into a phone,** half of it saying nothing is selected. Wide: **An empty pane** takes most of the window until you choose.
- **Checked by:** component

## 11. Keep the entity on screen at every depth

On a phone, height is easier to spare than width. The bot's header stays at the top, and the back link and title move to their own row below it.

From 600px the tabs take the place of that second row. The header folds away only when a phone keyboard is open or the page is under 480px tall.

- **Do:** Phone: **Rainy on top, then where you are.** It costs 48px of height and no width. Wide: **Rainy stays in view,** above the tabs.
- **Don't:** **Whose memory is this?** Two levels down, nothing says Rainy.
- **Checked by:** component

## 12. Name the parent in the back link

Show one step on every sub-page: the parent as a link, then the title. Leave it out when a tab or pane already shows the parent.

From 600px, a page below a tab shows its back link instead of the tabs, so the page header is never three rows. Never a full trail, and never a bare arrow.

- **Do:** Phone: **One line, one destination.** Wide: **One step back,** in the row where the tabs were.
- **Don't:** Phone: **The trail wraps;** the arrow does not say where it goes. Wide: **Six links** where one is needed, and an arrow that does not say where it goes.
- **Checked by:** component

## 13. Show places as tabs, or rows on a phone

From 600px, a bot's places are one line of tabs under its name. On a phone, the same places are rows on an index page.

- Tabs never scroll, wrap or shrink.
- No tabs inside a tab. The second level becomes rows.
- If the tabs do not fit on one line, use a sidebar, or rows when there is no room for one.

- **Do:** Phone: **Every place is visible** with its status or count. Wide: **One line of tabs.** Desktop, Shell and Files are rows, with the reason two are unavailable.
- **Don't:** Phone: **Two levels of tabs** and a scrollbar before any content. Wide: **Tabs inside tabs,** and the first starts at 30px.
- **Checked by:** component

## 14. Make filters look different from tabs

A tab changes where you are and has an underline. A filter changes which rows you see and is a small filled button. One set of filters on a page.

- **Do:** **Filled means filter.** All, Running and Failed stay on this page.
- **Don't:** Phone: **An underline** makes a filter look like another place. Wide: **Two underlined rows.** It is not clear which one leaves the page.
- **Checked by:** component

## 15. Give each header row one job

On a phone, the entity row says who, and the page row says where with its actions. From 600px, a 48px row has the name and actions, and a 36px row has the tabs or back link. No row wraps.

On a phone, two actions at most, as icons. From 600px the main actions have labels.

Less-used actions go under More: a sheet on a phone, a menu from 600px.

- **Do:** Phone: **More opens a bottom sheet** with a title and Close. Wide: **Actions beside the name.** More and its menu are one shape.
- **Don't:** **An icon tile, a title and buttons** spread over three rows.
- **Checked by:** component

## 16. Keep field text under its label

Field text sits under its label at every width. On a phone the background spans the screen with a clear bottom line. From 600px it becomes a box that hangs 12px out.

A choice is the same box, up to 320px. A switch ends its label's row, in line with the chevrons. Pressing the row flips it.

Touch inputs use 16px text, which stops iOS Safari zooming in.

Settings are grouped in cards (`Form card`). Each group has its name above it and one ground under all its settings, with a line between each, so no label or help text sits on the bare page. On a phone the card is a band from edge to edge, both sides. From 600px it is a bordered card as wide as its pane (on a launch page, its column), with each label and its help at the start and the switch, choice or field at the end. A long text field takes the card's width under its label. A row, search, field, choice or part on a rounded card's top or bottom edge takes the card's corners, also when a list wraps it, so its focus ring follows them. What is inside a part (a switch, a button, a mark, code) keeps its own corners.

- **Do:** Phone: **Label, field text and rows share one line.** Bio is focused. Wide: **Fields and choices are one box.** The switches end in line with the chevrons.
- **Don't:** Phone: **The box pushes its text to 37px.** Each switch takes three lines. Wide: **A field as wide as the window** for a short answer, and text off its label.
- **Checked by:** test

## 17. Make every field easy to find

The field background is only 1.07:1 against the page, so its line must reach 3:1. An error replaces the line and adds a message on the ruler.

- **Do:** **A #6b7482 line, about 3.4:1.** Name shows an error.
- **Don't:** **A 1.25:1 line.** The fields are easy to miss.
- **Checked by:** lint

## 18. Open choices where they were asked for

- Phone: a bottom sheet with a title and Close.
- From 600px: a menu that grows out of its box, as one shape.
- Close, Back, Escape or pressing outside dismisses it.
- One at a time. Only what is opened from inside one stacks on it.
- A choice in a dialog opens over the dialog, joined to its box, and never resizes or moves it.
- Forms and long content get a page.

- **Do:** Phone: **One sheet, named after its row.** Wide: **The box opens into its menu,** at the same width.
- **Don't:** Phone: **A sheet on a sheet,** with only a grab handle to close it. Wide: **A phone sheet across a desktop,** far from the row that opened it.
- **Checked by:** component

## 19. Keep button text readable

White text on the primary button needs at least 4.5:1. Buttons keep their own width.

- **Do:** **#2563eb is 5.2:1,** with one clear next step.
- **Don't:** **#3b82f6 is 3.7:1,** and they stretch with the page.
- **Checked by:** test
