## ADDED Requirements

### Requirement: Workflow templates save as they change

Workflow templates and their categories SHALL save on their own, with no Save or Discard. The opening prompt and step prompts SHALL save when their field is left or closed; other text SHALL save one second after the last key or when its field is left; every other change, and the keyboard's save shortcut, SHALL save at once. A save SHALL keep text typed meanwhile, the focus, the open prompt, and each step's identity. Removing a step that has a prompt SHALL ask first.

#### Scenario: Editing a workflow

- **WHEN** the user creates a workflow, names it and stops typing for a second
- **THEN** the workflow is stored, the header says "Saved", and no Save or Discard is shown

#### Scenario: Typing a prompt

- **WHEN** the user types in a step's prompt and has not left it
- **THEN** the header says "Not saved yet" and the stored prompt is unchanged until the field is left, and is then stored

#### Scenario: A new step is named during its save

- **WHEN** the user adds a step and types its title while the step is being saved
- **THEN** the title stays, the field keeps focus, and the template is stored with one such step

### Requirement: A workflow template that cannot be saved keeps its edits

A template the server would refuse SHALL NOT be sent: it SHALL keep its edits, the reason SHALL be shown, and other templates SHALL still save. A save the server refuses or does not receive SHALL keep the edits, say why, and offer Try again. When the server's templates change elsewhere, templates edited and not yet saved here SHALL keep these edits, and every other template SHALL take the server's state.

#### Scenario: A step without a title

- **WHEN** the user clears a step's title
- **THEN** the template keeps its edits and is stated as not saved with the reason, and other templates still save

#### Scenario: Changed on another client

- **WHEN** another client changes one template while the user has an unsaved change to a different one
- **THEN** both changes are stored

## MODIFIED Requirements

### Requirement: Workflows library in Settings

Settings SHALL have a **Workflows** category in its Automation group, between Macros and Recording, presented as a list that opens a template's editor in its place, one level at a time like every Settings collection. It SHALL list, create, edit, reorder, and delete only the templates of the server chosen in the Settings server selector, and SHALL NEVER present two servers' templates as one list. Selecting a connection that is unavailable or incompatible SHALL show that connection's state instead of templates. The list SHALL group templates by category in category order, followed by templates with no category, and SHALL show each template's step count and mark templates whose changes could not be saved. It SHALL offer a filter that matches a template's name, description, category, opening prompt, and step titles and prompts. A server with no templates SHALL show one empty state as the whole section, and New workflow SHALL be in the page header.

#### Scenario: Filtering by step prompt

- **WHEN** the user types a word that appears only in one template's step prompt
- **THEN** only that template and its category are listed

#### Scenario: Editing applies to one server

- **WHEN** two attached servers each hold a template with the same id and the user edits it with server A selected
- **THEN** the edit is sent only to server A and server B's template is unchanged

#### Scenario: No templates yet

- **WHEN** the selected server has no templates and the user opens Workflows
- **THEN** one empty state fills the section, saying how to create a workflow, and New workflow is in the page header

#### Scenario: Not saved marker

- **WHEN** the user clears a template's name and goes back to the list
- **THEN** the template is marked as not saved and keeps its edits
