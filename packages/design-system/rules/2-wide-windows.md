# Wide windows

A wide window has more room, a mouse and a keyboard. These pairs show what that changes.

## 20. Cap the width, keep the edge

Forms and text stop at 640px and stay on the left ruler. The space to the right is fine empty.

Centring moves the left edge whenever the window changes size.

A card takes the width of its pane (rule 16), and a page header's actions end on the pane's edge with it. The 640px stop is for prose and for fields that sit on the page with no card. A bot chat transcript is a conversation, not prose on a page: it fills its pane.

A launch page is the one exception, where a person lands before anything is open: a new project's start chooser, Home with no tabs, and an empty folder. It is one column of at most 640px, centred in its pane from 600px, with a heading and then cards. Inside it, the column is the ruler. Use `Launch`.

- **Do:** **Title, labels and fields** start on one edge. Switches end in line with the chevrons.
- **Don't:** **A centred column** leaves the ruler that its own title sits on.
- **Checked by:** test

## 21. Start tabs on the ruler

Tabs get their own 36px row under the name. Beside the name, they would start somewhere different for every bot, and a long name would push them off a narrow window.

- **Do:** **Profile starts at 24px** for every bot.
- **Don't:** **Tabs beside the name** jump when you switch bots.
- **Checked by:** test

## 22. Use a sidebar when tabs do not fit

Tabs suit a handful of places with short names. Settings has more, so its sections are a 256px sidebar.

If the line of tabs would overflow at 600px, the page uses a sidebar at every width above it.

There is no third pane. Something opened inside a section replaces that section, with a back link.

- **Do:** **Every section can be read** in one straight line down the ruler.
- **Don't:** **Eleven tabs** run off a narrow window, and are slow to scan on a wide one.
- **Checked by:** component

## 23. Turn second lines into columns

When a list has 560px, its second line becomes aligned columns under quiet headings. Below that, it folds back under the title.

The columns never sit further apart than their content needs: the list stops at 960px.

Things known by their picture open as tiles in a grid: bots, Home's widgets and workflows. Rows are for what is compared down the page. A collection page may also offer List as a view the reader picks, and remembers that choice.

Tiles of mixed sizes leave no holes (`TileGrid`): a tile grows into the cells the next one cannot use, and the order stays. Cards of one size (`CardGrid`) keep their width on a short last row.

- **Do:** **Name, schedule and last run** line up, so they can be compared down the page.
- **Don't:** **A stretched phone list.** The switch is a whole window away from its name.
- **Checked by:** component

## 24. Never hide an action behind hover

Hover may reveal shortcuts, but every action also sits in the row's More button. It shows on hover, on keyboard focus and on the selected row, and it is always there for touch.

- **Do:** **More appears in one fixed place.** Station scenes is selected and Lofi workflow is hovered.
- **Don't:** **Pin and Delete exist only under the mouse,** and appear where you were about to press.
- **Checked by:** component

## 25. Show where the keyboard is

Focus is a 2px accent ring around the same shape hover uses. Arrow keys move through a list and Enter opens. Escape follows rule 49.

Selection and focus look different, because they can be on different rows.

- **Do:** **Station scenes is selected,** Lofi workflow has focus.
- **Don't:** **Focus is on Lofi workflow,** but nothing shows it.
- **Checked by:** component

## 26. Measure the pane, not the window

A page reads the width of the pane it was opened in. Parts inside the page follow the page, so a 280px list beside its detail stays in the wide layout. Window chrome reads the window.

A narrow pane in a wide window shows the phone layout, still sized for its pointer.

A side pane beside a terminal is a narrow pane. Its edge is the phone's 16px, with every chevron, mark and heading on it. It is a dense tool, so its rows keep their own height.

- **Do:** **The pane is 360px, so it shows one level,** as on a phone.
- **Don't:** **The window is wide, so it shows two panes,** in 360px.
- **Checked by:** component
