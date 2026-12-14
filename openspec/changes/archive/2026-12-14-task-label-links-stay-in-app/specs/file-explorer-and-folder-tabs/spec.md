## MODIFIED Requirements

### Requirement: Markdown task surfaces

Markdown tasks SHALL be available both for one file and recursively for a
folder. The task surfaces SHALL parse checkboxes, expose progress, filter,
search, and grouping views, and SHALL honour the configured ignored-directory
patterns. A rendered task label SHALL NOT navigate the workspace or change its
location: a credential-free HTTP or HTTPS link in a task label SHALL open
through the normal external-link policy, and every other link SHALL open
nothing.

#### Scenario: Folder task view

- **WHEN** the user opens Markdown tasks for a folder
- **THEN** tasks are aggregated recursively with progress, filter, search, and
  grouping views
- **AND** configured ignored directories are excluded

#### Scenario: Single-file task view

- **WHEN** the user opens Markdown tasks for one file
- **THEN** its checkbox tasks and progress are presented

#### Scenario: External link in a task label

- **WHEN** a user activates a credential-free HTTP or HTTPS link in a rendered task label
- **THEN** it opens through the normal external-link policy
- **AND** the workspace does not navigate

#### Scenario: Task label link that is not an external URL

- **WHEN** a user activates a link in a rendered task label that is not a credential-free HTTP or HTTPS URL, such as a relative reference or a `mailto:` link
- **THEN** nothing opens and the workspace stays on the task surface

#### Scenario: Task label link that carries credentials

- **WHEN** a user activates a link in a rendered task label whose URL carries a username or password
- **THEN** nothing opens and the workspace stays on the task surface

#### Scenario: Fragment or empty link in a task label

- **WHEN** a user activates a fragment link or a link with no destination in a rendered task label
- **THEN** the link is intercepted and the workspace's location does not change

#### Scenario: Middle-click or modifier-click on a task label link

- **WHEN** a user activates a link in a rendered task label with a middle click, or a primary click with Ctrl, Cmd, or Shift held
- **THEN** it is intercepted like a primary click and does not open a new window at the application origin

#### Scenario: Right-click on a task label link

- **WHEN** a user right-clicks a link in a rendered task label
- **THEN** no link is opened and the context menu is unaffected
