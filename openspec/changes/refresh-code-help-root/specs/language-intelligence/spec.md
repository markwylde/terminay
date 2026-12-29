## MODIFIED Requirements

### Requirement: Language sessions are per project and language, shared and idle-reaped

The server SHALL share one session per project id and language server id across clients. Sessions SHALL start on first request, stop after bounded idle time without open documents or requests, and report `starting`, `ready`, or `unavailable`. The server SHALL cap concurrent sessions and return typed unavailable at capacity. A committed change to the canonical project root SHALL stop that project's sessions. The next language request SHALL start a session at the current root.

#### Scenario: Two clients open the same project

- **WHEN** two clients request language features for files in one project and language
- **THEN** both are served by the same language session rather than one session each

#### Scenario: Idle session

- **WHEN** a session has no open documents and receives no request for the bounded idle period
- **THEN** the session is shut down and its language server process exits

#### Scenario: Session cap reached

- **WHEN** a request would start a session beyond the server's concurrent session cap
- **THEN** the request returns a typed unavailable outcome and no session is started

#### Scenario: Project root changes while language help is active

- **WHEN** a different canonical root is committed for a project with a live language session
- **THEN** the previous session is stopped and the next language request starts a session in the new root
- **AND** other projects keep their own sessions

#### Scenario: Project root is unchanged

- **WHEN** a root edit is refused before committing or resolves to the current canonical root
- **THEN** the project keeps its language sessions
