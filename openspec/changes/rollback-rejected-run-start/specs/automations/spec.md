## MODIFIED Requirements

### Requirement: Run log

The server SHALL keep a bounded log of automation runs, retaining at most 100 runs per automation, less any runs a user has deleted or pruned and any runs outside the automation's keep-history period. When a run write exceeds the limit, the log SHALL drop the earliest recorded finished entries to make room. A run in progress SHALL stay in the log and remain addressable by its original run ID for Stop until it finishes. Each entry SHALL record the automation, the trigger kind and fire time, the subject, whether it was started by a trigger, by a user, or by an agent through MCP, the outcome — succeeded, failed with exit code, timed out, stopped, or skipped with a reason — the duration, and a bounded tail of the run terminal's final output. The log SHALL be server-owned, SHALL survive restart, and SHALL be available to clients that have authority over automations.

If the initial write for a running entry is rejected, the server SHALL refuse the start, discard the entry, and retain earlier entries subject to the usual retention rules.

#### Scenario: Output tail after the terminal closed

- **WHEN** a user opens a finished run whose terminal has closed
- **THEN** the run's outcome, exit code, duration, and final output tail are shown

#### Scenario: Log bound

- **WHEN** an automation has 150 finished runs and none of its runs have been deleted, pruned, or aged out
- **THEN** its oldest runs are dropped and its latest 100 remain

#### Scenario: Run started by an agent

- **WHEN** an agent starts a run with `run_automation`
- **THEN** the run is logged as started by an agent through MCP

#### Scenario: Skipped occurrences fill the log while a run is in progress

- **WHEN** 100 scheduled occurrences are skipped while the same run remains in progress
- **THEN** the log retains the live run and the newest 99 skipped occurrences, and Stop by the original ID ends the run and records its stopped outcome

#### Scenario: Initial run-log write is rejected

- **WHEN** saving a new running entry fails before the automation starts
- **THEN** the start is rejected before its action runs
- **AND** the rejected run is absent from history after the rejection and after the next successful log write
- **AND** the rejected write leaves earlier history entries available, subject to the usual retention rules
