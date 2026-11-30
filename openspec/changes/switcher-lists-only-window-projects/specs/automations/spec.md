## MODIFIED Requirements

### Requirement: Automation terminal space

Terminals launched by automations, and terminals that automation commands open through MCP, SHALL live in an automation terminal space on the owning server. That space SHALL NOT be a project: it SHALL NEVER appear in project ordering, project tabs, or the switcher, and SHALL persist independently of every project. Its terminals SHALL be listed in the Automations section, grouped by run, and in the Tabs section after every project, and opening one SHALL show it in a Home tab of its own, where a user can view, focus, type into, and close it as an ordinary terminal. Closing that Home tab SHALL leave the terminal running and listed; the terminal SHALL be closed only by its own close action. When a run ends, its terminal SHALL close unless the automation's "keep terminal after run" setting is on; terminals opened by a run through MCP SHALL remain open until closed.

#### Scenario: Run terminal closes by default

- **WHEN** a run of an automation with "keep terminal after run" off exits
- **THEN** its terminal closes and the run log keeps its outcome and output tail

#### Scenario: Keep terminal after run

- **WHEN** a run of an automation with "keep terminal after run" on exits
- **THEN** its terminal stays listed in the Automations section until the user closes it

#### Scenario: Agent spawned by a scheduled script

- **WHEN** a scheduled script opens a terminal through MCP and starts an agent in it
- **THEN** that terminal is listed in the Automations section under the run that opened it and stays open after the script exits

#### Scenario: Not a project

- **WHEN** projects are ordered, shown as project tabs, or listed in the switcher
- **THEN** the automation terminal space is absent

#### Scenario: Listed in Tabs

- **WHEN** the space holds a terminal and the user opens the Tabs section
- **THEN** that terminal is listed under Automations, after the projects

#### Scenario: Closing the tab keeps the terminal

- **WHEN** a user closes the Home tab showing a running automation terminal
- **THEN** the terminal keeps running and is still listed in the Automations section
