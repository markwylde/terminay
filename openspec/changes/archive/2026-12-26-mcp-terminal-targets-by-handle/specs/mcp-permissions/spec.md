## MODIFIED Requirements

### Requirement: Approval binds the exact request

An approval SHALL authorize only the exact operation and parameters that were shown in the prompt. The server SHALL retain the validated request from when the approval was created and SHALL execute that request, never a re-sent or altered one. The server SHALL revalidate the operation's targets when it executes. If a target changed or disappeared while the approval was pending, the operation SHALL fail with its ordinary error rather than act on the new state.

#### Scenario: Automation edited while pending

- **WHEN** an approval to update an automation is pending and a user edits that automation in Home before approving
- **THEN** the approved update fails with a conflict and does not overwrite the user's edit

#### Scenario: Titles change while a terminal write is pending

- **WHEN** an approval to run a command in a terminal is pending, terminal titles change, and the user allows it
- **THEN** the command is typed into the terminal the request's handle names and into no other

#### Scenario: Target terminal ends while pending

- **WHEN** the target terminal of a pending terminal write ends and the user then allows it
- **THEN** the call fails with `terminal_not_found` and nothing is typed anywhere

