## ADDED Requirements

### Requirement: Bounded waits

Every wait tool SHALL be bounded by its `timeout` in seconds or, without one, by the maximum wait of 900 seconds. When the bound elapses first, the wait SHALL succeed with its not-reached result and `timedOut: true`, never an error. The MCP tool schema and the dispatcher SHALL reject a `timeout`, or a `wait_for_idle` `seconds`, above the maximum. The ordinary request deadline SHALL NOT end a wait before its bound, including after an approval. Pending waits SHALL be limited by a concurrency pool separate from other operations.

#### Scenario: Timeout reached on a busy terminal

- **WHEN** `wait_for_idle` is called with `seconds: 30` and `timeout: 5` on a terminal that keeps printing
- **THEN** after 5 seconds it returns `idle: false` with `timedOut: true` and no error

#### Scenario: Quiet terminal before the timeout

- **WHEN** `wait_for_idle` is called with a `timeout` no shorter than `seconds` on a terminal that stays quiet
- **THEN** it returns `idle: true` with `timedOut: false`

#### Scenario: Not-reached results

- **WHEN** `wait_for_command` or `wait_for_attention` reaches its bound before its condition
- **THEN** it returns `completed: false` or `attention: false` with `timedOut: true`

#### Scenario: No timeout given

- **WHEN** a wait is called without `timeout`
- **THEN** it is bounded by the 900 second maximum

#### Scenario: Wait longer than the ordinary request deadline

- **WHEN** `wait_for_idle` is called with `seconds: 180`, or `wait_for_command` or `wait_for_attention` with `timeout: 600`
- **THEN** the ordinary request deadline does not end the request, and it returns the wait's own result

#### Scenario: Wait approved under Ask Permission

- **WHEN** Read Terminals is Ask Permission and the user approves a wait
- **THEN** the wait is still not ended by the ordinary request deadline before its bound

#### Scenario: A wait that never answers is still ended

- **WHEN** a wait's adapter has not answered by its bound plus the ordinary request deadline
- **THEN** the request ends with `timeout`

#### Scenario: Cancellation still wins

- **WHEN** the caller cancels a pending wait before its bound
- **THEN** it ends as cancelled, not as `timedOut: true`

#### Scenario: Wait above the maximum

- **WHEN** a wait is called with a `timeout` above 900 seconds, or `wait_for_idle` with `seconds` above 900
- **THEN** it is rejected and does not wait

#### Scenario: Pending waits do not starve other operations

- **WHEN** many waits are pending across connections
- **THEN** they are limited by a pool of their own, and ordinary operations still have their own concurrency slots
