## ADDED Requirements

### Requirement: Ordered client WebSocket transport sends

The client WebSocket byte transport SHALL write accepted frames in the order
their `send` calls were made. While an earlier send is waiting for transport
backpressure, a later send SHALL NOT write its frame before it. A send's abort
signal SHALL reject that send without failing the transport and without
changing the order of the sends around it.

#### Scenario: A small frame does not overtake a large frame

- **WHEN** a large frame is waiting for backpressure and a later small frame is sent
- **THEN** the small frame is written only after the large frame has been written

#### Scenario: An aborted queued send leaves the order intact

- **WHEN** a send queued between two unordered sends is aborted before it writes
- **THEN** it rejects without writing, the transport stays open, and the later send still writes after the earlier one

#### Scenario: Aborting a send does not fail the transport

- **WHEN** a send is aborted while it waits for backpressure or after its frame has been handed to the socket
- **THEN** that send rejects and the transport stays open
