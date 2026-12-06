## ADDED Requirements

### Requirement: Bounded inbound queue on the server WebSocket transport

The server WebSocket byte transport SHALL bound the inbound frames it buffers
for a consumer that is not reading. A frame that would take the queued byte
count above the transport's queue limit SHALL fail the transport closed with a
`resource` reason and retain no queued frames; a frame arriving after that
failure SHALL be discarded. A frame handed directly to a consumer that is
already waiting SHALL NOT count against the limit.

#### Scenario: A client floods the server WebSocket transport

- **WHEN** an authenticated client sends binary frames faster than the server consumes them until the queued bytes would exceed the transport's queue limit
- **THEN** the transport fails the connection with a `resource` close reason and retains no queued frames

#### Scenario: A frame that exactly fills the queue is retained

- **WHEN** queued frames plus an arriving frame bring the queued byte count exactly to the transport's queue limit
- **THEN** the frame is retained and the transport stays open

#### Scenario: A consumer that reads frees queue budget

- **WHEN** a consumer reads queued frames and a later frame arrives within the freed budget
- **THEN** the later frame is accepted and the transport stays open

#### Scenario: A waiting consumer keeps the queue empty

- **WHEN** the connection consumer is waiting for the next frame and a frame arrives
- **THEN** the frame is handed to the consumer and the queued byte count stays within the limit

#### Scenario: A frame arriving after the transport failed

- **WHEN** a frame arrives after the transport has failed for exceeding the queue limit
- **THEN** the frame is discarded and no queued bytes are retained
