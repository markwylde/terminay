## ADDED Requirements

### Requirement: Empty Home widgets offer one action

On the Home overview, the Bots, Automations, Workflows and Run history widgets SHALL each, while there are no bots, automations, workflows or runs, say so in one sentence and offer exactly one action. Bots SHALL offer to create a bot and Automations to create an automation. Workflows SHALL offer **Open Settings › Workflows**, which opens Settings at Workflows. Run history SHALL offer **Open automations**, which opens the Automations section.

#### Scenario: A workspace with nothing in it

- **WHEN** a user opens the Home overview with no bots, automations, workflows or runs
- **THEN** each of those four widgets shows one sentence and one button

#### Scenario: From the Workflows widget

- **WHEN** a user presses the empty Workflows widget's action
- **THEN** Settings opens at Workflows

#### Scenario: From the Run history widget

- **WHEN** a user presses the empty Run history widget's action
- **THEN** the Automations section is in front

## MODIFIED Requirements

### Requirement: Workflows section loading and empty states

Until the server's workflows have been read once, the section SHALL say that workflows are loading rather than that there are none. When no workflow can be shown, it SHALL say there are no workflows and that a workflow is launched from a terminal's Command Bar, and SHALL offer exactly one action, **Open Settings › Workflows**, which opens Settings at Workflows. When filters leave none of the existing workflows, it SHALL say that no workflow matches the view and offer **Reset view**.

#### Scenario: Before the first read

- **WHEN** the section opens before the server has answered the first workflow read
- **THEN** it says workflows are loading

#### Scenario: No workflows

- **WHEN** no terminal the dashboard lists has a workflow
- **THEN** the section says there are no workflows and that one is launched from a terminal's Command Bar, and its one action opens Settings at Workflows

#### Scenario: Nothing matches

- **WHEN** the filters leave no workflow to show while three exist
- **THEN** the section says no workflow matches the view, and Reset view shows all three
