## ADDED Requirements

### Requirement: The review looks at the change in the running app

The review SHALL start the app built from the pull request and give the reviewer tools that drive it, take screenshots, resize it and measure it. The reviewer SHALL be told to open every screen, state and width the change affects and judge what it sees against the rules, including how things line up. A rule break seen on screen SHALL be reported against the changed line that draws it. The reviewer SHALL NOT be able to leave the app, run code outside a page, or upload files through those tools.

#### Scenario: An icon off the trailing edge
- **WHEN** a pull request adds a header icon whose drawn edge stops short of the edge the icons below it end on
- **THEN** the reviewer opens that header, measures both edges and reports rule 3 against the line that sets the icon

#### Scenario: The app does not start
- **WHEN** the app is not ready within four minutes
- **THEN** the review judges the code alone and the report says it was not seen running and why

## MODIFIED Requirements

### Requirement: Every pull request is checked against the UI rules

Every pull request SHALL receive a commit status named "Check UI Adherence", which fails when a counted check rises. Every pull request that changes code SHALL also receive a status named "Review UI against the rules", which fails when the review reports a blocking finding that the author has not accepted.

#### Scenario: A pull request that changes no UI
- **WHEN** a pull request changes no file under `src/` or the shared UI packages
- **THEN** the counts are compared, nothing is reviewed, and both statuses pass

#### Scenario: A pull request that breaks a rule
- **WHEN** a pull request adds a native select and a browser confirm to a screen
- **THEN** "Check UI Adherence" fails and names both

### Requirement: The review judges only what the pull request changes

The review SHALL be given the written rules and the pull request's changes to UI files, and SHALL report only lines the pull request adds or edits. Each finding SHALL name a rule from 1 to 63, a changed file and a line, say what breaks the rule, and say what to do. A finding that names no such rule or file SHALL be dropped. A finding SHALL be blocking only when the rule plainly forbids what the line does, in the code or on screen; otherwise it is reported for a look and does not fail the status.

#### Scenario: Older code beside the change
- **WHEN** a pull request edits one line of a screen that already breaks other rules
- **THEN** only the edited line is judged

#### Scenario: A finding outside the change
- **WHEN** the reviewer names a file the pull request does not touch
- **THEN** that finding is not reported

### Requirement: The report is one comment on the pull request

The check SHALL publish its report as a single comment on the pull request, replaced on each push, listing each finding with its rule, place, problem and fix, and the screens the reviewer looked at in the running app. The report SHALL say when nothing was reviewed and why, and when the change was judged from the code alone and why. Text from the reviewer SHALL NOT be able to add headings, markup or mentions to the report.

#### Scenario: A second push
- **WHEN** the author pushes a fix
- **THEN** the same comment shows the new report

#### Scenario: What was looked at
- **WHEN** the reviewer opened the bot chat at two widths
- **THEN** the report lists both under "Looked at in the running app"

### Requirement: The review token stays with the reviewer

The review token SHALL be given to the review step alone, and from it to the reviewer's container alone. The app SHALL run from the pull request's E2E image in a container of its own that receives no secret, and the reviewer SHALL reach it only through the app's debugging port on a shared loopback. Nothing SHALL be mounted from the runner into either container. The reviewer SHALL be able to read files and drive the app and nothing else, SHALL receive no other secret from its environment, and its report SHALL have the tokens removed before it is printed or posted.

#### Scenario: The reviewer's tools
- **WHEN** the reviewer runs
- **THEN** it has file reading and searching tools and the app tools, and its environment holds only the path, a home directory and the token

#### Scenario: The app's container
- **WHEN** the app is started for the review
- **THEN** its container's environment holds no token
