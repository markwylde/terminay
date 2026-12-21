## ADDED Requirements

### Requirement: A document keeps its Desktop byte endpoint

Desktop SHALL hand a Local document one byte endpoint per load, as soon as the document can receive it, and SHALL keep it when the load finishes. If none was handed over by then, Desktop SHALL hand one over. Desktop SHALL replace the endpoint only when the document reloads or asks for a replacement. A client whose Local endpoint is replaced while it is in use SHALL be told that the endpoint ended, and SHALL have none of its unsent frames delivered on the new one.

#### Scenario: Load finishes after the client has spoken

- **WHEN** a document sends its client hello before its load finishes
- **THEN** the hello reaches the server on the endpoint it was sent on
- **AND** the server accepts one connection for that load

#### Scenario: Endpoint was not handed over early

- **WHEN** a document's load finishes and no endpoint has been handed over
- **THEN** Desktop hands one over

#### Scenario: Reload while the outgoing page recovers

- **WHEN** a document reloads and the outgoing page asks for a replacement before the new page can receive one
- **THEN** the new page is handed its own endpoint and does not wait for its deadline

#### Scenario: Reload or replacement

- **WHEN** a document reloads, or asks for a replacement
- **THEN** Desktop hands over one fresh endpoint and retires the previous one

#### Scenario: In-page navigation

- **WHEN** a document navigates within itself without loading again
- **THEN** its endpoint stays in use

#### Scenario: Endpoint replaced under a live client

- **WHEN** another Local endpoint reaches a document whose client is using the first
- **THEN** that client is told its endpoint ended and recovers without waiting for its deadline

#### Scenario: Abandoned attempt still waiting to send

- **WHEN** an attempt is abandoned while its hello waits for an endpoint, and a replacement is asked for
- **THEN** the abandoned hello is never sent on the replacement
