## ADDED Requirements

### Requirement: Hosted signaling recovers without a restart

While exposure is on, a server SHALL restore a lost or unusable pairing-room or reconnect-host registration by itself. Each attempt SHALL have a bounded duration, each scope SHALL have at most one attempt in progress and one retry pending with a bounded growing delay, and a registration that succeeds SHALL NOT be torn down by an earlier attempt.

#### Scenario: An attempt that is never answered

- **WHEN** signaling accepts a registration connection and never answers it
- **THEN** the server abandons the attempt and tries again

#### Scenario: A signaling path dies without a close

- **WHEN** a signaling endpoint that has been pinging the server goes silent for longer than twice its ping interval, counting only time the server was running
- **THEN** the server drops the socket and registers again

#### Scenario: Several refreshes fail during one outage

- **WHEN** more than one refresh of the same scope fails and signaling then recovers
- **THEN** the scope registers once and stays registered

#### Scenario: Live peers during a signaling outage

- **WHEN** signaling is lost while peers are connected
- **THEN** those peers stay connected while the server restores the registration

#### Scenario: Server identity reset during an outage
- **WHEN** an exposed server's identity is reset while signaling cannot be reached
- **THEN** exposure stays on and the server keeps registering under its new identity

#### Scenario: Exposure stopped during an outage

- **WHEN** exposure is stopped while a retry is pending
- **THEN** no further registration is attempted

#### Scenario: A failed attempt is diagnosable

- **WHEN** a registration attempt fails
- **THEN** the server records one of a closed set of failure classes, with no error text, address, or credential

## MODIFIED Requirements

### Requirement: Exposure is explicit and administrator-controlled

Servers SHALL NOT be remotely reachable until an administrator enables exposure, either through **Expose this server…** on a client host, through the embedded server's **Automatically expose server on startup** setting, or through the standalone server's explicit `--expose` configuration. The setting and `--expose` each count as the administrator's standing decision for that data root. The setting SHALL default to off. Exposure SHALL connect the server to an authenticated WebRTC signaling endpoint before advertising a pairing URL, except as a standalone startup with unreachable signaling allows, apply the explicit approval policy, generate a short-lived pairing URL and QR code, display exposure expiry, signaling and relay health, paired devices, and live connections, and allow the administrator to generate another pairing URL, revoke a device, or stop exposure. Hosted pairing links SHALL take the form `<app-server>/?s=<session-id>&hostName=<optional>#<secret>`. `<app-server>` is the configured App Server origin, `https://app.terminay.com` by default. The session origin produced from the configured Session Server template remains the WebRTC peer, and `hostName` is a non-secret default label from the exposing machine. Direct pairing links SHALL take the form `https://<direct-origin>/v1/?hostName=<optional>#<secret>`, where the direct origin is the server's own signaling listener.

#### Scenario: Server is unreachable before exposure

- **WHEN** neither an administrator nor the standalone configuration has enabled exposure
- **THEN** the server is not remotely reachable

#### Scenario: Standalone exposure at startup

- **WHEN** a standalone server starts with `--expose` naming one or more modes
- **THEN** it registers each mode's pairing room and reconnect host before readiness reports a pairing URL

#### Scenario: Signaling is unreachable at standalone startup

- **WHEN** a standalone server starts with `--expose` while a mode's signaling endpoint cannot be reached or does not answer
- **THEN** the server keeps running and reports readiness
- **AND** it reports the pairing URL it is registering and keeps trying until it succeeds or exposure is stopped
- **AND** a runtime request to expose, and Desktop exposure, still fail and report the error

#### Scenario: Signaling refuses a standalone registration at startup

- **WHEN** the signaling endpoint answers a startup registration with a refusal
- **THEN** exposure fails closed and startup reports the failure

#### Scenario: Desktop exposure at startup

- **WHEN** Terminay Desktop starts with **Automatically expose server on startup** enabled
- **THEN** after the workspace window is shown, the embedded server is exposed exactly as if the administrator had selected **Expose this server…**
- **AND** a failure to expose is reported through remote-access status and does not block startup
- **AND** the administrator can stop exposure from the connections menu for that session without changing the setting

#### Scenario: Desktop startup with the setting off

- **WHEN** Terminay Desktop starts with **Automatically expose server on startup** off, which is the default
- **THEN** the embedded server is not exposed until the administrator selects **Expose this server…**

#### Scenario: Host registers before pairing is advertised

- **WHEN** a server is exposed
- **THEN** it registers the fragment-derived pairing room (`host-ready`) and its server host key before it is reachable for pairing or reconnect

#### Scenario: Create pairing link while exposed

- **WHEN** the administrator selects **Create pairing link** while the server is already exposed
- **THEN** a new one-time fragment is minted and that room is registered
- **AND** a pairing room a client has already joined is not re-shown

#### Scenario: Stopping exposure preserves local work

- **WHEN** the administrator stops exposure
- **THEN** pairing and reconnect are blocked
- **AND** Local Desktop use and server-owned work continue running

#### Scenario: Pairing link names the configured manager

- **WHEN** a server whose App Server is `https://app-pr123.dev.terminay.com` creates a hosted pairing link
- **THEN** the link is on `https://app-pr123.dev.terminay.com` and not on `https://app.terminay.com`

### Requirement: Explicit generation liveness signals

Generation liveness SHALL use explicit signals only. A generation SHALL fail, exactly once, when the peer or ICE connection reports `failed` or `closed`; the ICE `disconnected` grace period expires, where grace starts only when the peer is also not `connected`; a required lane (`control`, `application`, `terminal`, `assets`) leaves `open` after the handshake; the application-protocol reader ends; or the heartbeat bound is exceeded. Traffic patterns SHALL NOT be a liveness signal: quiet PTY output, hydration bursts, and outbound pauses SHALL never be classified, inferred from, or acted on.

#### Scenario: ICE blip while the peer stays connected is ignored

- **WHEN** ICE reports `disconnected` while `connectionState` remains `connected`
- **THEN** the generation is kept and live terminal output continues

#### Scenario: Grace expiry replaces the generation once

- **WHEN** the peer reports `disconnected`, or ICE reports `disconnected` while the peer is also not `connected`
- **THEN** the generation either recovers inside grace or is replaced once without a page reload

#### Scenario: A connection the server ends releases its peer

- **WHEN** the server ends a hosted peer's application connection, as when its heartbeat bound is exceeded, and no lane reports that it closed
- **THEN** the peer is closed within the ICE recovery grace period and stops counting as one of its device's live windows
- **AND** the connection is reported as disconnected

#### Scenario: Quiet output is not a failure

- **WHEN** a terminal produces no output for minutes
- **THEN** no traffic-pattern inference is made and the generation stays live

### Requirement: Uniform exposure for embedded and standalone servers

The same exposure model SHALL apply to an embedded Local server and to standalone `terminay-server`. Both SHALL provision a stable hosted session origin from the configured Session Server template through one shared server-owned implementation, persist it in the data root, and reuse it across restarts while it still matches the configured template. A persisted origin that does not match the configured template SHALL be replaced by a newly minted one. Desktop and the CLI SHALL both start the server-owned hosted pairing host, registering the fragment-derived pairing room and the signed reconnect host before a pairing URL is advertised (except at a standalone startup with unreachable signaling), and SHALL accept authenticated application transports on the `application` data channel. Desktop SHALL always serve the built server UI archive; the standalone server SHALL serve the UI archive that its distribution bundles.

#### Scenario: Standalone server exposes identically

- **WHEN** standalone `terminay-server` is exposed
- **THEN** it registers the pairing room and signed reconnect host in the same way Desktop does

#### Scenario: Session origin survives restart

- **WHEN** a standalone server restarts against the same data root
- **THEN** it advertises the same session origin and saved devices reconnect without pairing again

#### Scenario: Changing the Session Server mints a new origin

- **WHEN** a server restarts with a Session Server template that its persisted session origin does not match
- **THEN** it mints and persists a new session origin from the configured template and advertises only that origin

#### Scenario: CLI serves the UI archive when configured

- **WHEN** a client pairs with a standalone server whose distribution bundles the UI archive
- **THEN** the CLI serves that archive to the client
