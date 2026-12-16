## MODIFIED Requirements

### Requirement: Workflow tone

Each shown workflow SHALL have one tone, used by every status filter, count, mark, and sort in the section and by the sidebar count: **Needs you** when any step is `failed` or `needs_input`, or when the workflow could not be restored; otherwise **Working** when a step is `running`; otherwise **Done** when every step is `done`; otherwise **Idle**. A column whose tone is Needs you SHALL be marked as needing the user.

#### Scenario: A step needs the user

- **WHEN** an agent sets a step to `needs_input` with the note "Keep finished workflows?"
- **THEN** that column is marked as needing the user, and shows the step with a red marker and the note

#### Scenario: Failed and running

- **WHEN** one step failed and a later step is running
- **THEN** the workflow's tone is Needs you

### Requirement: Workflows status filter

The section SHALL offer status filters **Needs you**, **Working**, and **Done**, by tone. Any number MAY be selected; none selected SHALL mean every tone, and with any selected only workflows of a selected tone SHALL be shown. Each filter SHALL show how many workflows in the included projects have its tone, and SHALL expose whether it is selected to assistive technology.

#### Scenario: Two status filters

- **WHEN** a user selects Needs you and Working
- **THEN** workflows of those tones are shown, and Done and Idle workflows are not

### Requirement: Workflows grouping

The section SHALL offer grouping by **None**, **Project**, or **Workflow**. By Project, each project's workflows SHALL form one group named by the project; by Workflow, workflows sharing a name SHALL form one group named by it. Each group SHALL state how many workflows it holds and how many have each of the Needs you, Working, and Done tones. Groups SHALL be ordered by their first workflow under the chosen sort. A column SHALL NOT repeat the project or workflow name its group shows, except as its label.

#### Scenario: Grouping by project

- **WHEN** a user groups by Project with workflows in three projects
- **THEN** three groups are shown, each named by its project, and no column names its project

#### Scenario: Grouping by workflow

- **WHEN** a user groups by Workflow and three workflows are named "OpenSpec: Propose → Ship"
- **THEN** one group of that name holds those three columns

### Requirement: Workflows sort

The section SHALL offer four sorts. **Needs you first** SHALL order by tone (Needs you, Working, Idle, Done), then by most recent step time. **Recently updated** SHALL order by the latest start or end time of any step, newest first, with workflows that have none last. **Most progress** SHALL order by share of steps done, most first. **Name** SHALL order by the label shown, then workflow name, then terminal title.

#### Scenario: Needs you first

- **WHEN** one workflow is running, one has a failed step, and one is finished
- **THEN** the failed one comes first, then the running one, then the finished one

#### Scenario: Recently updated

- **WHEN** workflow A's latest step started 2 minutes ago and workflow B's ended 10 minutes ago
- **THEN** A comes before B

#### Scenario: Sorting by name

- **WHEN** a user sorts by Name and two workflows from one template are titled "Beta" and "Alpha"
- **THEN** "Alpha" comes before "Beta"

### Requirement: Home sidebar sections

While Home is selected, the workspace SHALL offer a Home sidebar that lists these sections, in this order: **Home**, **Tabs**, **Bots**, **Automations**, **Workflows**, **Recordings**, **Pull requests**, and **Issues**. **Pull requests** SHALL be listed only while at least one enabled forge source serves pull requests with its Pull requests on Home setting on, and **Issues** only while one serves issues with its Issues on Home setting on. Both SHALL be hidden from a client whose authorization is bound to a project. **Pull requests** SHALL carry a count of open pull requests that request the user's review, and **Issues** a count of open issues assigned to the user, each drawn in the neutral badge tone and omitted when zero or unknown.

Activating a section SHALL open it as a Home tab, or bring its tab to the front where one is already open, so that no section is ever open twice. The sidebar SHALL show as current the section that owns the Home tab in front, and SHALL show none as current when no Home tab is open. A tab opened from within a section SHALL count as belonging to that section; for example, a bot's tab belongs to Bots, an automation's tab to Automations, and a recording's replay to Recordings.

The Home sidebar SHALL NOT show any project's Explorer, Documentation, Agents, or Git panes, and a project's sidebar SHALL NOT show the Home sections. The sidebar items SHALL be reachable by keyboard, and SHALL expose the current section to assistive technology.

#### Scenario: Choosing a section

- **WHEN** a user activates Tabs in the Home sidebar and no Tabs tab is open
- **THEN** a Tabs tab opens in front and Tabs is shown as current

#### Scenario: Section already open

- **WHEN** a user activates Automations in the Home sidebar while an Automations tab is open behind another tab
- **THEN** that tab comes to the front and no second Automations tab opens

#### Scenario: Current section follows the tab in front

- **WHEN** a user brings an automation's tab to the front
- **THEN** the sidebar shows Automations as current

#### Scenario: Bot tab belongs to Bots

- **WHEN** a user brings a bot's tab to the front
- **THEN** the sidebar shows Bots as current

#### Scenario: Section remembered

- **WHEN** a device that last had the Automations tab in front selects Home again, or reconnects with Home selected
- **THEN** the Automations tab is in front and the sidebar shows Automations as current

#### Scenario: Storage unavailable

- **WHEN** device storage is unavailable, full, or disabled
- **THEN** Home opens with the Home section's tab, the sidebar shows Home as current, and no error is reported

#### Scenario: Sidebars do not mix

- **WHEN** a user moves between Home and a project
- **THEN** Home shows only its own sections and the project shows only its own sidebar panes

#### Scenario: Replay belongs to Recordings

- **WHEN** a user brings a recording's replay tab to the front
- **THEN** the sidebar shows Recordings as current

#### Scenario: Workflows sits between Automations and Recordings

- **WHEN** a user selects Home
- **THEN** the sidebar lists Home, Tabs, Bots, Automations, Workflows, and Recordings in that order

#### Scenario: Forge sections follow forge sources

- **WHEN** the Gitea extension is enabled with a forge source serving pull
  requests and issues
- **THEN** the sidebar lists Pull requests and Issues after Recordings

#### Scenario: No forge source

- **WHEN** no enabled extension contributes a forge source
- **THEN** the sidebar lists Home, Tabs, Bots, Automations, Workflows, and
  Recordings and nothing after them

#### Scenario: Review count

- **WHEN** two open pull requests request the user's review
- **THEN** Pull requests carries the count 2

## ADDED Requirements

### Requirement: Compact section tabs never scroll sideways

On a compact workspace a Home section's tabs SHALL be one line that never
scrolls sideways, wraps or shrinks its labels. When the tabs and their counts
do not fit the page's width, they SHALL be offered as one choice that names the
selected tab and its count and opens the list of tabs. Choosing a tab SHALL do
the same either way.

#### Scenario: Tabs that fit

- **WHEN** Workflows is open on a page 390 pixels wide and its four tabs fit
- **THEN** the tabs are one row, and the arrow keys move along it

#### Scenario: Tabs that do not fit

- **WHEN** Tabs is open on a page 390 pixels wide and its tabs with their counts
  are wider than the page
- **THEN** one choice shows the selected tab and its count, and nothing on the
  page scrolls sideways
