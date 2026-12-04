## ADDED Requirements

### Requirement: Provider requests settle once the CLI has exited

Under the bounded provider process execution contract, a provider request SHALL settle within one second of the provider CLI process exiting, even when a process the CLI started still holds the CLI's output pipes. Settling SHALL release the server's ends of those pipes. Once the CLI has exited, its outcome is fixed: a timeout or cancellation that arrives later SHALL NOT turn a completed exit into an error.

#### Scenario: Timed-out request whose CLI started a helper

- **WHEN** a provider CLI starts a helper process that inherits its output pipes and the request times out
- **THEN** the request settles with the typed timeout error within one second of the CLI being terminated, although the helper still holds the pipes

#### Scenario: Cancelled request whose CLI started a helper

- **WHEN** a provider CLI starts a helper process that inherits its output pipes and the request is cancelled
- **THEN** the request settles with the typed cancellation error within one second of the CLI being terminated, although the helper still holds the pipes

#### Scenario: Oversized output from a CLI that started a helper

- **WHEN** a provider CLI that started a pipe-holding helper writes more than the output cap
- **THEN** the request settles with the typed oversized-result error

#### Scenario: CLI succeeds while a helper still holds its pipes

- **WHEN** a provider CLI writes its result and exits successfully while a helper process it started still holds its output pipes
- **THEN** the request settles with all of the output the CLI wrote before exiting, without waiting for the helper

#### Scenario: CLI fails while a helper still holds its pipes

- **WHEN** a provider CLI exits with a non-zero status while a helper process it started still holds its output pipes
- **THEN** the request settles with an error, without waiting for the helper

#### Scenario: The server lets go of the pipes

- **WHEN** a request whose CLI started a helper has settled and the helper keeps writing to the inherited output pipe
- **THEN** the helper's writes fail because the server no longer holds the read end

#### Scenario: Timeout after the CLI has exited

- **WHEN** a provider CLI exits successfully and the request's timeout or cancellation arrives before the request has settled
- **THEN** the request settles with the CLI's output rather than a timeout or cancellation error
