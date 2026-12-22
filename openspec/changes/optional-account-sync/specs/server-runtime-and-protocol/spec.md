## MODIFIED Requirements

### Requirement: Authentication and pairing authority

Local embedded bootstrap credentials SHALL be random, short-lived, scoped to the supervised server, and never placed in normal logs or persistent URLs. Remote first pairing SHALL require the one-time URL secret plus explicit host approval of the device-bound match code, or proof of a live server invite as the `account-sync` capability defines, and the public server or session identifier SHALL NOT be sufficient authority. Reconnect SHALL prove possession of the registered origin-bound device key before receiving a fresh connection ticket, and the ticket SHALL be valid only on the peer that received it.

#### Scenario: Pairing with only a public identifier

- **WHEN** a client presents only the public server or session identifier
- **THEN** pairing is refused

#### Scenario: Reconnecting

- **WHEN** a registered device reconnects
- **THEN** it proves possession of its origin-bound device key before receiving a fresh connection ticket
