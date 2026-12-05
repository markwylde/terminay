## MODIFIED Requirements

### Requirement: Post-reconnect restoration

After reconnecting, the client SHALL reload the authoritative workspace snapshot, resubscribe feature projections from confirmed revisions, and reattach each mounted terminal from its confirmed position or a fresh checkpoint. Recovery SHALL use bounded retry with backoff and SHALL remain active until it succeeds, the user selects another connection, or the window closes. A failed recovery SHALL be visible and actionable and the application SHALL NOT remain silently mounted with disposed terminal clients.

A terminal whose resume from its rendered position is refused because that position is no longer within the server's retained replay window SHALL treat the refusal as a recoverable discontinuity: it SHALL request a fresh presentation through the same bounded, deadlined recovery used for a congestion skip, SHALL keep its last completed display visible meanwhile, and SHALL end hydrated at the live head. The refusal SHALL NOT be presented as a terminal error while a fresh presentation has not yet been attempted.

The server SHALL also refuse a resume, in the same way, when the output since the rendered position is larger than the bounded initial replay a fresh presentation may carry. An attach reply SHALL never be larger than the protocol can send, so a display that fell behind SHALL NOT receive a protocol-limit error, and a Retry from the same position SHALL NOT fail the same way again.

#### Scenario: Reconnection completes

- **WHEN** a client reconnects
- **THEN** it reloads the authoritative workspace snapshot, resubscribes projections from confirmed revisions, and reattaches each mounted terminal from its confirmed position or a fresh checkpoint

#### Scenario: Recovery keeps failing

- **WHEN** recovery repeatedly fails
- **THEN** it retries with bounded backoff and remains visible and actionable until it succeeds, another connection is selected, or the window closes

#### Scenario: Rendered position has left the replay window

- **WHEN** a terminal reattaches after a transport loss during which the shell printed more than the server retains, so its rendered position is behind the replay window
- **THEN** the server refuses the resume, the terminal requests a fresh presentation through bounded recovery, the same terminal session comes back hydrated with one panel, and new output streams afterwards

#### Scenario: Missed output is larger than an attach reply carries

- **WHEN** a terminal resumes from its rendered position and the shell has since printed more than the bounded initial replay, though still within the replay window
- **THEN** the server refuses the resume with a presentation-unavailable result rather than a protocol-limit error, the terminal recovers onto a fresh presentation from the live head, and every later resume or Retry from that position is refused the same way rather than failing

#### Scenario: Missed output fits an attach reply

- **WHEN** a terminal resumes from its rendered position and the output since then is within the bounded initial replay
- **THEN** the server replays exactly that missed output in the reply
