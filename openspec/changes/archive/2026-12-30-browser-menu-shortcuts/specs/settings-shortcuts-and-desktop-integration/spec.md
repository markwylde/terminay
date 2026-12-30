## MODIFIED Requirements

### Requirement: In-page menu commands do not depend on a binding

A host that draws its application menu in page SHALL invoke a command by naming it, not by synthesising the keystroke its accelerator would produce. A command that ships with no default binding SHALL therefore be invocable from that menu, and SHALL reach the same dispatch the Desktop native menu and the accelerator reach.

A command row SHALL show its configured platform shortcut and expose it to assistive technology. An unbound row SHALL omit both hints.

#### Scenario: An unbound command in the in-page menu
- **WHEN** a user selects an in-page menu entry for a command that has no accelerator bound
- **THEN** the command runs and the entry exposes no visual or accessibility shortcut hint

#### Scenario: One dispatch for every route
- **WHEN** a command is invoked from the in-page menu, the native menu, or its accelerator
- **THEN** all three reach the same command dispatch

#### Scenario: A rebound command in the in-page menu
- **WHEN** a user changes a command's shortcut and assigns its former shortcut to a different command
- **THEN** the original command's menu entry shows its new shortcut, exposes it to assistive technology, and selecting it runs the original command
