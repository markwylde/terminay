## ADDED Requirements

### Requirement: A connected event stream starts a new retry budget

The server SHALL reconnect a failed or ended SSE source up to five times in a row, with a growing delay, and then record the trigger as failed with no next retry. A run that delivers an event, or stays open for at least 10 seconds after reporting *connected*, SHALL start a new budget and delay. A source blocked by a resource limit, or cancelled, SHALL NOT be retried.

#### Scenario: A quiet stream is closed over and over

- **WHEN** a quiet SSE stream connects, stays open for a minute and ends, many more than five times
- **THEN** the trigger reconnects every time and is never failed

#### Scenario: The stream cannot be reached

- **WHEN** an SSE source fails without connecting on its first run and on five retries
- **THEN** the trigger is failed and has no next retry

#### Scenario: The stream drops as soon as it connects

- **WHEN** an SSE stream reports connected and ends within 10 seconds without an event, on its first run and on five retries
- **THEN** the trigger is failed and has no next retry

#### Scenario: A stable connection after failures

- **WHEN** an SSE source fails four times, then stays connected for 10 seconds and ends
- **THEN** it has five retries again, starting at the shortest delay
