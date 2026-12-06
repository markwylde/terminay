## MODIFIED Requirements

### Requirement: Dashboard view modes

The dashboard SHALL offer exactly three view modes over one model — List, Board, and Projects — selectable from the view switch at the end of the dashboard's search card, which names each mode, marks the current mode as pressed, and is reachable by keyboard. Every mode SHALL present the same facts, differing only in arrangement: a status, count, or name SHALL NEVER read one way in one mode and another way in another.

- **List** SHALL present every project as a header row followed by its panels, one unwrapped line each.
- **Board** SHALL present one column per canonical status group, in the reading order Idle, Working, Needs you, Done, followed by the Untracked column. Each column holds one card per agent, or per panel where no agent owns it, named with the project it belongs to. Board is a triage view and MAY omit a project that has nothing in a column.
- **Projects** SHALL present one card per project holding that project's panels and agents.

The selected mode SHALL be per-device presentation state, SHALL NEVER be written to server-owned workspace state, and SHALL be remembered across reconnects. That memory SHALL be a hint: when it cannot be read, or when device storage is unavailable, the dashboard SHALL show the List view and SHALL report no error.

#### Scenario: Switching mode

- **WHEN** a user selects a different view mode
- **THEN** the dashboard re-arranges into that mode over the same projects, panels, and agents

#### Scenario: Mode switch in the search card

- **WHEN** the dashboard is shown on a wide window
- **THEN** the List, Board and Projects buttons sit at the end of the search card, and the shown mode's button is pressed, while the summary of need you, working, done and idle stays a summary in the filter row

#### Scenario: Board column order

- **WHEN** the Board view is shown
- **THEN** its columns read, from the start of the reading direction, Idle, Working, Needs you, Done, Untracked

#### Scenario: Mode is remembered

- **WHEN** a device that last used the Board view reopens the dashboard
- **THEN** the Board view is shown

#### Scenario: Storage unavailable

- **WHEN** device storage is unavailable, full, or disabled
- **THEN** the dashboard shows the List view and reports no error

#### Scenario: Two devices, different modes

- **WHEN** one device selects the Board view while another shows the List view of the same workspace
- **THEN** each device keeps its own mode and neither changes the other

#### Scenario: Board column with nothing in it

- **WHEN** no agent or panel in the workspace is in a status group
- **THEN** that Board column is shown as empty rather than removed, and no project is claimed to be missing

### Requirement: Board grouping by project

While the Board view is selected the dashboard SHALL offer a "Group by project" switch at the end of the filter row in the dashboard's search card, reachable by keyboard and stating whether grouping is on. The control SHALL NOT be offered in the List or Projects view. With grouping on, the Board SHALL keep its columns in the same order as the ungrouped Board — Idle, Working, Needs you, Done, and Untracked — and SHALL band them into one lane per project, in the window's tab order, each lane naming its project and, when more than one connection is attached, the server that owns it. The Untracked column's collapsed state SHALL apply to it in every lane. A lane SHALL hold exactly the cards the ungrouped Board presents for that project, each under the column the ungrouped Board places it in: grouping SHALL NEVER add, remove, or re-classify a card. Two projects on different servers SHALL NEVER share a lane. A project with nothing in any column MAY be given no lane. Activating a lane's heading SHALL activate that project.

Whether the Board is grouped SHALL be per-device presentation state, SHALL NEVER be written to server-owned workspace state, and SHALL be remembered across reconnects. That memory SHALL be a hint: when it cannot be read, or when device storage is unavailable, the Board SHALL be ungrouped and SHALL report no error.

#### Scenario: Grouping the Board
- **WHEN** a user on the Board view turns on "Group by project" in a workspace with agents in two projects
- **THEN** the Board shows one lane per project, each holding that project's cards under the Idle, Working, Needs you, Done, and Untracked columns, in that order

#### Scenario: Grouping changes no card
- **WHEN** the Board is switched between grouped and ungrouped
- **THEN** the same cards are presented in both, each under the same column, and the columns keep the same order

#### Scenario: Control is absent off the Board
- **WHEN** the List or Projects view is selected
- **THEN** no "Group by project" control is offered

#### Scenario: Activating a lane heading
- **WHEN** a user activates a lane's project heading
- **THEN** that project is selected and Home is left

#### Scenario: Grouping is remembered on this device
- **WHEN** a device that last grouped the Board reopens the dashboard on the Board view
- **THEN** the Board is grouped by project

#### Scenario: Unreadable grouping preference
- **WHEN** the remembered grouping cannot be read
- **THEN** the Board is ungrouped and no error is reported

### Requirement: Workflows section lists the window's workflows

The Workflows section SHALL show every workflow attached to a terminal panel that the window's dashboard lists, in the section's chosen view. While the section is not narrow and shows Columns, the columns SHALL form one horizontally scrolling row. A workflow whose terminal the dashboard does not list SHALL NOT be shown. The section SHALL cover the window's one server and SHALL NOT merge workflows across servers.

#### Scenario: Workflows from two projects

- **WHEN** project A has two terminals with workflows and project B has one
- **THEN** the Workflows section shows three workflows

#### Scenario: Terminal the dashboard does not list

- **WHEN** the server reports a workflow for a terminal session that no dashboard panel row holds
- **THEN** no workflow is shown for it

### Requirement: Workflows group layout

While grouped, not narrow, and showing Columns, the section SHALL offer to lay groups out **Side by side**, one after another in the one horizontally scrolling row, or as **Rows**, each group a row of its own that scrolls sideways independently, with the rows stacked and scrolling vertically. In Stack and List, groups SHALL be stacked one above another whatever the layout.

#### Scenario: Project rows

- **WHEN** a user groups by Project and chooses Rows while the section shows Columns and is not narrow
- **THEN** each project is a row of its own, and scrolling one row sideways does not move the others

#### Scenario: Grouped Stack

- **WHEN** a user groups by Project while the section shows Stack
- **THEN** each project's heading is followed by its workflows' long cards, one above another

### Requirement: Reset view

**Reset view** SHALL return every option to its default: the Stack view, no text, no status selected, every project included, no grouping, Side by side, Needs you first, Full notes, finished shown, normal width, and no group folded.

#### Scenario: Reset view

- **WHEN** a user has switched to List, filtered, grouped, and sorted the section and activates Reset view
- **THEN** every option returns to its default, the section shows Stack, and every workflow is shown

### Requirement: Workflows view is per-device and remembered

The section's view, filters, grouping, layout, sort, density, toggles, and folded groups SHALL be per-device presentation state, NEVER written to server-owned state. A device SHALL restore them when the section is next shown, including after the client reloads. When device storage is unavailable or unreadable, or the stored view is not one the section offers, the section SHALL use the defaults and report no error.

#### Scenario: Restored after reload

- **WHEN** a user switches to Columns, groups by Project in Rows, and the client reloads
- **THEN** the Workflows section shows Columns, grouped by Project in Rows

#### Scenario: Two devices

- **WHEN** one device groups the section by Workflow
- **THEN** no other device's Workflows section changes

#### Scenario: Storage unavailable

- **WHEN** device storage is unavailable, full, or disabled
- **THEN** the section opens with the default view and no error is reported

### Requirement: Workflows toolbar on a narrow width

While narrow, the toolbar SHALL show the full-width text filter and the status filter, and place the project filter, grouping, sort, notes, Show finished, and Reset view behind one **View options** control. The layout control, Narrow columns and the view switch SHALL NOT be offered, and the section SHALL show its Columns view, stacked as narrow requires, whatever view it remembers. Every option SHALL be reachable by scrolling the section. While not narrow, View options SHALL NOT be offered and the section SHALL use the collection frame.

#### Scenario: Toolbar on a phone

- **WHEN** a phone shows the Workflows section
- **THEN** the text filter and status filter are shown, grouping, sort, and notes are behind a collapsed View options control, and neither the layout control, Narrow columns nor the view switch is offered

#### Scenario: Narrow and back

- **WHEN** a section that remembers List is narrowed and then widened again
- **THEN** it shows Columns while narrow and List again once wide

## ADDED Requirements

### Requirement: Workflows frame on a wide pane

While not narrow, the Workflows section's search card SHALL hold its text filter and its view switch. The filter row SHALL hold the multi-select status filters with their counts, then Projects, Group and Sort as menus, then Display. Display SHALL hold Layout and Notes as choices and Show finished and Narrow columns as switches. Layout, Notes and Narrow columns SHALL be dimmed, with "Applies to Columns" said under them, while Stack or List is shown.

#### Scenario: Toolbar on a wide window

- **WHEN** a wide window shows the Workflows section in Stack
- **THEN** the search card holds the text filter and the view switch, the filter row holds the status filters, Projects, Group, Sort and Display, and in Display, Layout, Notes and Narrow columns say they apply to Columns

### Requirement: Workflows views

While not narrow, the Workflows section SHALL offer **Stack**, **Columns** and **List**, opening in Stack.

- **Columns** SHALL show each workflow as the tall column the column content requirement describes.
- **List** SHALL show one row per workflow under Workflow, Status, Progress, Current step and Elapsed headings. Its title opens the workflow's terminal.

Every view SHALL show the workflows that the filters and Show finished leave, in the chosen sort and grouping. A workflow that cannot be restored SHALL say so in every view.

#### Scenario: Workflows as a list
- **WHEN** a user switches Workflows to List
- **THEN** each workflow is one row with its status in words, its done and total steps, its current step and its elapsed time

#### Scenario: Columns keeps the timeline
- **WHEN** a user switches Workflows to Columns
- **THEN** each workflow is a tall column with its brief and its vertical step timeline

### Requirement: Workflows Stack view shows the workflow bar

In Stack, each workflow SHALL be a full-width card. The card's title SHALL open the workflow's terminal, and the card SHALL show:

- its status in words;
- its title;
- its template name;
- its project when not grouped by Project;
- its elapsed time;
- the workflow bar that its terminal shows.

Collapsed, the bar SHALL read as the terminal's collapsed strip does: the settled steps out of the total, the small step map, and the current steps in words. A control on the card SHALL expand the bar to the full step map of markers, short titles and times, and collapse it again. The full map SHALL scroll sideways inside the card when it is wider than the card. Expanding a card SHALL be transient: it SHALL change no other card, no terminal's workflow bar, and nothing stored. The card SHALL offer no step actions.

#### Scenario: Stack shows the strip
- **WHEN** the Stack view shows a workflow with 3 of 9 steps settled and step 4 running
- **THEN** its card shows 3/9, the small step map and step 4's title, as the terminal's collapsed workflow bar does

#### Scenario: Expanding one card
- **WHEN** a user expands one workflow's bar in Stack
- **THEN** that card shows every step's marker, short title and time, and the other cards stay collapsed

#### Scenario: Expansion is not remembered
- **WHEN** a user expands a card and the client reloads
- **THEN** every card in Stack is collapsed and the terminal's own workflow bar is as it was
