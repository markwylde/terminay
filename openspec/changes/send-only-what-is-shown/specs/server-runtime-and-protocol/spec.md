## ADDED Requirements

### Requirement: Compressed frames on request

A client that can inflate raw DEFLATE SHALL advertise `connection.deflate-frames` in its hello. The server SHALL compress the frames it sends on that connection only when the client advertised the capability and the connection's route permits it. The hosted route and the network WebSocket route SHALL permit it, and the desktop's in-process route SHALL NOT. The server SHALL NOT compress `server_hello`, and the client SHALL NOT compress any frame it sends.

A compressed frame SHALL be the ASCII magic `TRMZ`, a big-endian 32-bit original length, and the raw DEFLATE encoding of exactly one protocol frame. Each frame SHALL be decodable without any other frame. The server SHALL compress only frames of at least 1 KiB, and only when the compressed form is smaller. Compression SHALL be applied after every queueing, ordering, coalescing, skip and congestion decision. Queue limits and terminal unconfirmed-byte budgets SHALL be measured in original frame bytes.

The client SHALL inflate each compressed frame, in arrival order, to the identical original bytes before decoding it. A frame that inflates to more than its declared length, to more than the negotiated maximum frame size, or to a different length than it declared SHALL fail the connection as a malformed frame.

#### Scenario: Remote client with inflate support

- **WHEN** a phone that supports `DecompressionStream('deflate-raw')` connects over the hosted route and the server sends a 200 KiB terminal checkpoint
- **THEN** the frame crosses the lane compressed and the client decodes exactly the bytes the server encoded

#### Scenario: Client that does not ask

- **WHEN** a client's hello does not advertise `connection.deflate-frames`
- **THEN** every frame it receives is an uncompressed protocol frame

#### Scenario: Desktop local connection

- **WHEN** the desktop's own workspace connects to its in-process server
- **THEN** no frame is compressed, whatever the client advertised

#### Scenario: Congestion is measured before compression

- **WHEN** a terminal lane approaches its unconfirmed-byte budget on a compressed connection
- **THEN** the budget is counted in original frame bytes, and congestion is declared at the same point as on an uncompressed connection

#### Scenario: Inflated frame exceeds its declared length

- **WHEN** a compressed frame inflates past its declared length or the maximum frame size
- **THEN** the client stops inflating and fails the connection as a malformed frame

### Requirement: Per-kind connection traffic summary

Every server connection SHALL count, per message kind, the frames it sends, their original bytes and their bytes on the wire. A kind SHALL be `terminal` for terminal output and skips, `event:<event>` for subscription events, `result:<operation>` for query and command results, and the envelope type for every other frame. Every 10 seconds in which the connection sent anything, and once when it closes, the connection SHALL report the counts accumulated since its previous report as a metadata-only delivery diagnostic. The server SHALL write it to its diagnostic log as a `traffic` record with the route. The record SHALL NOT contain payloads, terminal bytes, paths, identities or addresses.

#### Scenario: Reconnect traffic is attributable

- **WHEN** a phone reconnects and the server sends terminal hydration and workspace projections
- **THEN** within 10 seconds the log has a `traffic` record that gives the bytes sent as `terminal`, as each `event:<event>`, and as each `result:<operation>`, original and on the wire

#### Scenario: Idle connection

- **WHEN** a connection sends nothing for 10 seconds
- **THEN** no `traffic` record is written for that interval
