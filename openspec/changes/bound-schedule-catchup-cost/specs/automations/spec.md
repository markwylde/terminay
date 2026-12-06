## MODIFIED Requirements

### Requirement: Missed schedules are skipped and reported

A scheduled occurrence that came due while the server was not running SHALL NOT be run on restart. The server SHALL record each automation that missed at least one occurrence, with the number missed and the time of the latest occurrence. The number missed SHALL be counted up to a fixed bound, so working out what was missed SHALL stay within a bounded amount of work that does not grow with the number of missed occurrences beyond that bound: a schedule with very many missed runs, such as a per-minute schedule asleep for months, SHALL NOT be evaluated one occurrence at a time on the server's event loop, and the time of the latest missed occurrence SHALL remain exact. The next time a client with authority over automations attaches, it SHALL present a brief, non-alarming notice listing those automations, each with a control to run it now, and a control to dismiss the notice. Dismissing it or running an automation from it SHALL clear that entry for every client. The notice SHALL NEVER run anything on its own.

#### Scenario: Server closed over a scheduled time

- **WHEN** an hourly automation's server is stopped for three hours and then restarted
- **THEN** none of the three occurrences runs, and the automation is recorded as having missed three runs

#### Scenario: Long outage on a frequent schedule

- **WHEN** a per-minute automation's server is off for months and then starts
- **THEN** the automation is recorded as missed with a count up to the fixed bound and the time of its latest missed occurrence, and the server does not evaluate every missed minute

#### Scenario: Outage longer than the count bound

- **WHEN** an automation misses more occurrences than the fixed bound
- **THEN** it is recorded with the bound as its missed count and the exact time of its latest missed occurrence

#### Scenario: Notice on next attach

- **WHEN** a user attaches after automations were missed
- **THEN** a brief notice explains that these automations were scheduled to run while Terminay was closed, lists them, and offers to run each now

#### Scenario: Running from the notice

- **WHEN** the user runs one automation from the notice
- **THEN** that automation runs once and its entry disappears from the notice on every client
