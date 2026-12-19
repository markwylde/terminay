## MODIFIED Requirements

### Requirement: Workflows library in Settings

Settings SHALL have a **Workflows** category in its Automation group, between Macros and Recording, presented as a list that opens a template's editor in its place, one level at a time like every Settings collection. It SHALL list, create, edit, reorder, and delete only the templates of the server chosen in the Settings server selector, and SHALL NEVER present two servers' templates as one list. Selecting a connection that is unavailable or incompatible SHALL show that connection's state instead of templates. The list SHALL group templates by category in category order, followed by templates with no category, and SHALL show each template's step count and mark templates with unsaved changes. It SHALL offer a filter that matches a template's name, description, category, opening prompt, and step titles and prompts. A server with no templates SHALL show one empty state as the whole section, and New workflow SHALL be in the page header.

#### Scenario: Filtering by step prompt

- **WHEN** the user types a word that appears only in one template's step prompt
- **THEN** only that template and its category are listed

#### Scenario: Editing applies to one server

- **WHEN** two attached servers each hold a template with the same id and the user edits it with server A selected
- **THEN** the edit is sent only to server A and server B's template is unchanged

#### Scenario: No templates yet

- **WHEN** the selected server has no templates and the user opens Workflows
- **THEN** one empty state fills the section, saying how to create a workflow, and New workflow is in the page header
