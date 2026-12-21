## ADDED Requirements

### Requirement: Abandoned host queries

A foreground, working-directory, process-table or host-statistics query that its caller replaces, gives up on at a deadline, or disposes SHALL release its caller at once, with the reason it was abandoned, and SHALL ask the host process answering it to stop. A query abandoned before it starts SHALL start no host process. Abandoning a query SHALL NOT end or disturb the process that hosts the terminal service, whatever part of the query's output has arrived, including when an attached debugger makes the request while that output is being delivered. Output that arrives after a query is abandoned SHALL be discarded.

#### Scenario: Replaced while its output is being delivered

- **WHEN** a fresh foreground observation replaces one whose process-table output is being delivered at that moment
- **THEN** the hosting process keeps running and the fresh observation settles

#### Scenario: Given up on before the host answers

- **WHEN** a caller gives up on a query at its deadline while its host process has not answered
- **THEN** the caller is released with that reason without waiting for the process, and the process is asked to stop

#### Scenario: Output after a query is abandoned

- **WHEN** a host process writes output after its query was abandoned
- **THEN** the output is discarded and the caller's outcome does not change

#### Scenario: Abandoned before it starts

- **WHEN** a query is requested with a request that has already been abandoned
- **THEN** no host process starts
