## MODIFIED Requirements

### Requirement: Language session lifecycle in the extension host

The extension SHALL supervise, count, reap, and cancel language sessions under
its rules for bounded child resources. Stdin errors SHALL stay within their
session so the extension process and its other sessions remain available. A
language server child death SHALL count once against the extension's crash
accounting. Quarantine, disablement, or shutdown SHALL end the extension's
language sessions and make pending and subsequent requests return a typed
unavailable outcome.

#### Scenario: Language server child dies

- **WHEN** a language server child process exits unexpectedly
- **THEN** the death counts once against the contributing extension's crash
  accounting and the diagnostic history records it

#### Scenario: Language server stdin errors during child exit

- **WHEN** a language server's stdin reports one or more write errors before or
  after its child process exits
- **THEN** the extension process and its other sessions stay available, and the
  affected session reports the child exit once with its exit code or signal
  when available and settles pending requests as unavailable

#### Scenario: Extension quarantined

- **WHEN** a language server extension is quarantined or disabled
- **THEN** its language sessions end and requests for them return a typed
  unavailable outcome

#### Scenario: Shutdown

- **WHEN** the extension host shuts down
- **THEN** its language sessions are cancelled and their language server children
  are terminated with the extension's other bounded work
