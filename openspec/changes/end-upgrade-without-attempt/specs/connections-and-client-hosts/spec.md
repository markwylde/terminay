## MODIFIED Requirements

### Requirement: A followed attempt ends on its own ending

A followed attempt SHALL end on the attempt's own ending, as the server reports it:

- succeeded: every step done;
- unchanged: every step done, saying the server was already on that release;
- rolled back: **Running** failed with the reason and the restored release;
- failed: the step the attempt was in failed, with the reason.

The connection-level endings SHALL also end it:

- the server stays offline through the reconnect deadline, or the connection layer stops trying: **Restarting** failed, saying the server did not come back. A later return SHALL NOT reopen the card;
- the server returns advertising attempts and no matching attempt has been received for the pending start request when the reconnect deadline expires: **Starting the upgrade** failed, saying the server did not report an upgrade attempt. The card can be closed. A later ending alone SHALL NOT reopen it. A pending attempt published after the deadline SHALL be followed as an observed attempt;
- the server returns as one this client cannot speak to: **Running** failed with the connection's explanation.

An ending of another attempt SHALL NOT end a followed attempt. The client SHALL NOT decide an ending from the version the server runs or from times. Each ending SHALL be told once in the Notifications list.

#### Scenario: Already current

- **WHEN** a phone confirms an upgrade and the server's helper finds nothing to install
- **THEN** the card ends with every step done, saying the server was already on that release, without waiting for any deadline

#### Scenario: Success

- **WHEN** the attempt ends as succeeded on `5.2.0`
- **THEN** every step is done, the warning icon is gone, and the Notifications list holds one entry saying the server is now on `5.2.0`

#### Scenario: Rolled back

- **WHEN** the attempt ends as rolled back
- **THEN** the card marks **Running 5.2.0** failed with the reason and says `5.1.1` is running again

#### Scenario: Helper never starts

- **WHEN** the attempt ends as failed because the upgrader did not start
- **THEN** **Starting the upgrade** is failed with the reason and the command to run

#### Scenario: Server does not come back

- **WHEN** the server stays offline through the reconnect deadline
- **THEN** **Restarting** is failed, saying the server did not come back, the Notifications list holds one entry, and the window keeps its ordinary offline presentation

#### Scenario: Server comes back without the requested attempt

- **WHEN** a connection drops while sending a start request, the server returns advertising attempts, and the client has received no matching attempt by the reconnect deadline
- **THEN** **Starting the upgrade** is failed, the Notifications list holds one entry explaining that the server did not report an upgrade attempt, and the card can be closed
- **AND** a later connection loss is not reported as part of that upgrade

#### Scenario: A late attempt is reported

- **WHEN** the server publishes an ending for the original request after the device has ended its wait and closed the failed card
- **THEN** the card stays closed and the ending adds no notice

#### Scenario: Back as an incompatible server

- **WHEN** the connection returns and the server is one this client cannot speak to
- **THEN** **Running 5.2.0** is failed with the explanation of which side needs updating
