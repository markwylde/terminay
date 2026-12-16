## MODIFIED Requirements

### Requirement: The review judges only what the pull request changes

The review SHALL be given the written rules and the pull request's changes to UI files, and SHALL report only lines the pull request adds or edits. Each finding SHALL name a rule from 1 to 62, a changed file and a line, say what breaks the rule, and say what to do. A finding that names no such rule or file SHALL be dropped. A finding SHALL be blocking only when the rule plainly forbids what the line does; otherwise it is reported for a look and does not fail the status.

#### Scenario: Older code beside the change
- **WHEN** a pull request edits one line of a screen that already breaks other rules
- **THEN** only the edited line is judged

#### Scenario: A finding outside the change
- **WHEN** the reviewer names a file the pull request does not touch
- **THEN** that finding is not reported
