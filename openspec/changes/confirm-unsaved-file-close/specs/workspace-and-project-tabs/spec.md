## MODIFIED Requirements

### Requirement: Project close protection

Closing a project SHALL proceed immediately when all of its terminals are at their shell prompts and none of its file panels holds unsaved edits. A project that holds unsaved file edits SHALL first ask once whether to save them all, discard them or cancel; it SHALL close only after every save succeeds, or after Discard. Saving stops at the first failure and brings that file in front. Pending Document view edits SHALL be saved after that question and before the project closes; if that fails, the project SHALL stay open with that file in front. Discarded edits SHALL be kept until the project really closes, so declining a later question keeps them. If one or more project terminals have non-shell foreground processes, Terminay SHALL report the affected terminal count and ask whether to **Close project** or **Keep running**. Moving a project or terminal between views SHALL NOT be a close and SHALL NEVER trigger this warning.

#### Scenario: All terminals idle
- **WHEN** a project with nothing unsaved, whose terminals are all at their shell prompts, is closed
- **THEN** it closes immediately

#### Scenario: Busy project terminals
- **WHEN** one or more of a project's terminals have non-shell foreground processes
- **THEN** the affected terminal count is reported and Close project or Keep running is offered

#### Scenario: Moving instead of closing
- **WHEN** a project or terminal moves between views
- **THEN** no close warning is triggered

#### Scenario: Project with unsaved file edits
- **WHEN** a project holding unsaved file edits is closed
- **THEN** one question names what is unsaved and offers Save, Discard or Cancel, and Cancel or a failed save keeps the project open with its drafts

#### Scenario: Discard, then keep running
- **WHEN** the user answers Discard and then keeps the project open at the running-process question
- **THEN** the project stays open with the unsaved edits
