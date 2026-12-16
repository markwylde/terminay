## ADDED Requirements

### Requirement: Remote terminals off screen hold no attachment

On a connection whose host profile is not the desktop's local server, a terminal panel SHALL hold an attachment only while it is on screen. A panel is on screen when its project and folder workspace is the one in front and its panel is visible in that workspace. A panel that leaves the screen SHALL detach. It SHALL keep its emulator, its rendered buffer and the position it last rendered. A panel that mounts off screen SHALL NOT attach until it first comes on screen. A panel that comes on screen SHALL resume from the position it last rendered, and SHALL attach as a fresh presentation if it has never rendered. A refused resume position SHALL be handled as Post-reconnect restoration specifies.

A panel off screen SHALL attach when the workspace projection reports its session exited, so that its trailing output, exit event and auto-close are delivered, and when local input is dispatched to it, holding that input until the attachment controls the session. A panel attached this way SHALL stay attached until it is next shown and hidden again. On the desktop's local connection, every mounted terminal panel SHALL stay attached whether or not it is on screen.

#### Scenario: Background terminal on a phone

- **WHEN** a phone shows one terminal while another terminal in a background tab prints continuously
- **THEN** the server sends no output for the background terminal

#### Scenario: Switching to a background terminal

- **WHEN** the user switches to a terminal that printed while it was hidden
- **THEN** it resumes from the position it last rendered, shows the output it missed, and continues live with one panel and no duplicated or missing bytes

#### Scenario: Page load with several terminals

- **WHEN** a remote workspace loads with nine terminals and one of them on screen
- **THEN** only that terminal hydrates, and each of the others hydrates when it is first shown

#### Scenario: Hidden terminal exits

- **WHEN** a hidden terminal's session exits with code 0 and auto-close on successful exit is enabled
- **THEN** the panel attaches, receives its exit, and closes as it would if it were on screen

#### Scenario: Macro writes to a hidden terminal

- **WHEN** a local macro sends input to a terminal that is not on screen
- **THEN** the panel attaches and the input is delivered once the attachment controls the session

#### Scenario: Desktop local connection

- **WHEN** a terminal in a background tab prints on the desktop's local connection
- **THEN** that panel stays attached and renders the output as it arrives

## MODIFIED Requirements

### Requirement: Post-reconnect restoration

After reconnecting, the client SHALL reload the authoritative workspace snapshot, resubscribe feature projections from confirmed revisions, and reattach each mounted terminal that holds an attachment from its confirmed position or a fresh checkpoint. A mounted terminal that holds no attachment because it is off screen SHALL NOT be reattached by recovery; it SHALL resume when it next comes on screen. Recovery SHALL use bounded retry with backoff and SHALL remain active until it succeeds, the user selects another connection, or the window closes. A failed recovery SHALL be visible and actionable and the application SHALL NOT remain silently mounted with disposed terminal clients.

A terminal whose resume from its rendered position is refused because that position is no longer within the server's retained replay window SHALL treat the refusal as a recoverable discontinuity: it SHALL request a fresh presentation through the same bounded, deadlined recovery used for a congestion skip, SHALL keep its last completed display visible meanwhile, and SHALL end hydrated at the live head. The refusal SHALL NOT be presented as a terminal error while a fresh presentation has not yet been attempted.

The server SHALL also refuse a resume, in the same way, when the output since the rendered position is larger than the bounded initial replay a fresh presentation may carry. An attach reply SHALL never be larger than the protocol can send, so a display that fell behind SHALL NOT receive a protocol-limit error, and a Retry from the same position SHALL NOT fail the same way again.

#### Scenario: Reconnection completes

- **WHEN** a client reconnects
- **THEN** it reloads the authoritative workspace snapshot, resubscribes projections from confirmed revisions, and reattaches each attached terminal from its confirmed position or a fresh checkpoint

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

#### Scenario: Off-screen terminal after reconnection

- **WHEN** a remote client reconnects while a terminal is mounted off screen without an attachment
- **THEN** recovery does not attach it, and it resumes from its rendered position when it is next shown
