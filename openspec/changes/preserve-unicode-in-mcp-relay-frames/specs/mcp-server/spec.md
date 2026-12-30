## ADDED Requirements

### Requirement: Bot relay UTF-8 frames

The `terminay` and `terminay_bot` relays SHALL preserve Unicode in both directions and cap each forwarded frame at 131072 UTF-8 bytes including its envelope and newline. If forwarding a bounded message would exceed the limit, the call SHALL receive a bounded JSON-RPC error with its original ID if the error fits. Oversized frames without a correlatable call SHALL be discarded. The connection SHALL remain usable.

#### Scenario: Large Unicode tool result

- **WHEN** the host sends a tool result containing accented text, Cyrillic, box-drawing characters and emoji that fits the relay limit
- **THEN** the agent receives the original text and can make another call on the same connection

#### Scenario: Large Unicode tool request

- **WHEN** the agent sends a request with Unicode text and the authenticated relay frame fits the limit
- **THEN** the host receives the original text and the relay stays connected

#### Scenario: Request exceeds the forwarding limit

- **WHEN** a complete request fits the receiving hop's limit but its forwarding envelope exceeds the byte budget
- **THEN** that request gets a JSON-RPC error with its own ID and the next call can complete on the same connection

#### Scenario: Response exceeds the forwarding limit

- **WHEN** the host sends a bounded response that exceeds the byte budget when re-encoded for the adapter
- **THEN** the agent receives a size error for that response's ID if the error fits, and its next call can complete

#### Scenario: Notification exceeds the forwarding limit

- **WHEN** a notification fits the receiving hop's limit but exceeds the budget when forwarded
- **THEN** the relay path discards the notification without replying and the next call can complete on the same connection
