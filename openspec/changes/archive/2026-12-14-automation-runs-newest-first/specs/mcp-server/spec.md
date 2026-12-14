## MODIFIED Requirements

### Requirement: Automation management tools

Terminay SHALL expose these automation tools:

- `list_automations` lists the owning server's automations, each with its id, name, enabled state, trigger, action kind, next scheduled run where there is one, and the most recent run's status, outcome and start time.
- `get_automation` returns one automation's full definition.
- `list_automation_runs` returns a bounded page of one automation's most recent runs, newest first.
- `create_automation` creates an automation.
- `update_automation` replaces one automation's name, trigger, action, or settings, and requires the revision the caller last read.
- `delete_automation` deletes one automation without stopping runs already in progress.
- `set_automation_enabled` enables or disables one automation.
- `run_automation` starts one run now.
- `stop_automation_run` stops one run in progress.
- `remove_automation_run` deletes one finished run from an automation's run log.
- `prune_automation_runs` removes an automation's finished runs that started more than a given number of whole days ago.
- `dismiss_missed_runs` clears the missed-schedule notice for one automation, or for all automations.

Automations are server-wide, so these tools SHALL address every automation on the owning server from both project-scope and workspace-scope capabilities. They SHALL NEVER address another server's automations. Definitions SHALL be validated exactly as automations saved from the Automations section are. Removing, pruning and dismissing SHALL follow the same rules as the Automations section: a run in progress is never removed, and dismissing runs nothing. They SHALL be audited with the MCP principal as the actor. `run_automation` for a subject-terminal action SHALL require a subject terminal handle that the caller could address with its own scope. A project-scope caller SHALL NEVER see the subject terminal, subject project, or output tail of a run whose subject lies outside its project; those fields SHALL be withheld from its results. Every automation tool SHALL be governed by the MCP permission policy.

#### Scenario: Agent schedules a script

- **WHEN** an agent in a project terminal calls `create_automation` with a daily 09:00 schedule that runs `~/bin/report.sh`, and the request is permitted
- **THEN** the automation is created on the owning server, appears in every client's Automations section, and the tool returns its id

#### Scenario: Stale update

- **WHEN** an agent calls `update_automation` with a revision older than the automation's current one
- **THEN** the update fails with a conflict and the automation is unchanged

#### Scenario: Run log from another project

- **WHEN** a project-scope caller lists the runs of an automation triggered by an agent finishing in a different project
- **THEN** the run outcomes and times are returned without the subject terminal, subject project, or output tail

#### Scenario: Subject terminal outside scope

- **WHEN** a project-scope caller calls `run_automation` for a write-text automation naming a terminal handle outside its project
- **THEN** the request is refused and nothing runs

#### Scenario: Pruning keeps a run in progress

- **WHEN** an agent calls `prune_automation_runs` with zero days while one run is in progress
- **THEN** every finished run is removed and the run in progress remains

#### Scenario: The newest run is the last run and the newest page

- **WHEN** an automation has five runs, its first run failed and its fifth run succeeded, and an agent lists its automations and calls `list_automation_runs` with a limit of 2
- **THEN** `list_automations` reports the fifth run's status, outcome and start time as `last_run`, and `list_automation_runs` returns the fifth and fourth runs, newest first
