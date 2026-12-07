## ADDED Requirements

### Requirement: Missed firings are counted within a bound

When a trigger's schedule fell due while the server was not running, the trigger SHALL record the number of missed firings up to a fixed bound and the time of the latest miss, without evaluating every missed firing one at a time on the server's event loop. The firings themselves remain skipped, as the missed-firings rule requires.

#### Scenario: Frequent schedule after a long outage

- **WHEN** a per-minute trigger's server starts after being off for months
- **THEN** the trigger shows its missed firings with a count up to the fixed bound, and the server does not evaluate every missed minute

#### Scenario: Outage longer than the count bound

- **WHEN** a trigger misses more firings than the fixed bound
- **THEN** it shows the bound as its missed count and the exact time of its latest missed firing
