## ADDED Requirements

### Requirement: A failing client listener stays local to that listener

`TerminayClient` SHALL isolate each call to an event, resync or
connection-state listener. A listener that throws SHALL NOT disconnect the
client, reject pending requests, drop subscriptions, interrupt the operation
that notified it, or stop other listeners being notified. The client SHALL
report what was thrown to its `onListenerError` hook, else `console.error`.
Transport and frame-decoding failures SHALL still disconnect the client.

#### Scenario: An event listener throws

- **WHEN** a subscription's event listener throws while a request is pending
- **THEN** the client stays connected, the request still completes, the
  subscription's other listeners and other subscriptions keep receiving events,
  and the error is reported with the subscription's id

#### Scenario: A resync listener throws

- **WHEN** a resync listener throws
- **THEN** the client stays connected, later events are still delivered, and
  the error is reported

#### Scenario: A connection-state listener throws

- **WHEN** a connection-state listener throws while the client connects, closes
  or becomes stale
- **THEN** that operation completes as it would without the listener, and the
  error is reported

#### Scenario: A late listener throws during replay

- **WHEN** a listener attached after events were buffered throws on the first
  replayed event
- **THEN** it still receives the rest of the replay and the client stays
  connected

#### Scenario: The error hook throws

- **WHEN** the `onListenerError` hook itself throws
- **THEN** the client stays connected and the error goes to `console.error`

#### Scenario: The transport fails or a frame cannot be decoded

- **WHEN** the transport's incoming stream fails or delivers a malformed frame
- **THEN** the client disconnects, rejects pending requests and becomes stale
