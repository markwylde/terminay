## ADDED Requirements

### Requirement: Server upgrade indication in the header and connection menu

The header connections control SHALL show a warning icon beside the server label while the active tab's server reports an upgrade available, and SHALL add that fact and the available version to the control's accessible name. The icon SHALL describe the active tab's server only. The connection menu SHALL mark every attached server that reports an upgrade available with its available version, and SHALL offer **Upgrade server…** on each one whose status says the server can carry out the upgrade. For a server that cannot, the menu SHALL show the reason and the command its status gives, with a copy action, and no upgrade action. The indication SHALL be the same on Desktop, browser, and phone-width hosts, and SHALL never appear for **Local**.

#### Scenario: Active server has an upgrade

- **WHEN** the active tab's server reports version `5.2.0` available
- **THEN** the header control shows the warning icon and its accessible name states that an upgrade to `5.2.0` is available

#### Scenario: Another attached server has an upgrade

- **WHEN** an attached server that is not the active tab's reports an upgrade
- **THEN** the header shows no warning icon, and that server's row in the connection menu is marked and offers **Upgrade server…**

#### Scenario: Server cannot upgrade itself

- **WHEN** an attached server reports an upgrade it cannot carry out
- **THEN** its menu row shows the reason and a copyable command, and no **Upgrade server…** action

#### Scenario: Local

- **WHEN** the active tab's server is **Local**
- **THEN** no server upgrade icon or action is shown; the Desktop update action is unaffected

## MODIFIED Requirements

### Requirement: Confirming and following a server upgrade

Choosing **Upgrade server…** SHALL open a confirmation in the host's in-page window frame that names the server, its running version, and the available version, and states that the connection to that server drops briefly and that its terminals keep running. When the server offers the recreate mode, the confirmation SHALL offer both modes with in-place preselected, and SHALL state beside recreate that it ends every terminal on that server. Nothing SHALL be sent to the server until the user confirms.

While the upgrade is in progress the menu row SHALL say so, the upgrade action SHALL be unavailable on every client attached to that server, and the connection's drop and return SHALL use the ordinary reconnecting presentation. When the server's status reports the outcome, the client SHALL tell it once as an entry in the header Notifications list, counted on the Notifications control like every other notification and kept until dismissed: the new version on success, or the failure reason and the restored version on failure. The outcome SHALL NOT be drawn as a separate popup over the workspace. A client that sees no status from that server within the reconnect deadline SHALL report that the server did not come back and SHALL keep its ordinary offline presentation.

#### Scenario: Confirmation names the versions

- **WHEN** the user chooses **Upgrade server…** on a server running `5.1.1` with `5.2.0` available
- **THEN** the confirmation names both versions and the brief disconnect, and no request has been sent

#### Scenario: Container with the socket

- **WHEN** the server offers both modes
- **THEN** the confirmation offers in-place, preselected, and recreate with a statement that recreate ends every terminal

#### Scenario: Cancel

- **WHEN** the user dismisses the confirmation
- **THEN** no request is sent and the server's status is unchanged

#### Scenario: Refused

- **WHEN** the user confirms and the server refuses because an upgrade is already running
- **THEN** the confirmation stays open with that reason and no progress card is shown

#### Scenario: Confirming shows the steps

- **WHEN** the user confirms and the server accepts
- **THEN** the confirmation is replaced by a progress card, centred and modal over the whole window, listing **Starting the upgrade** done, **Installing 5.2.0** running, and **Restarting** and **Running 5.2.0** waiting

#### Scenario: Recreate wording

- **WHEN** the user confirms the recreate mode
- **THEN** the card's third step reads **Recreating the container**

#### Scenario: The restart is a step, not an error

- **WHEN** the server restarts during a followed upgrade and the connection drops
- **THEN** the same card, in the same place, shows **Restarting** running, no stall or connection-lost text is shown, and the connection's status reads "Restarting for upgrade…"

#### Scenario: Card survives the reconnect

- **WHEN** the connection returns and the workspace is replaced on the new connection
- **THEN** the same progress card is still shown

#### Scenario: Reloaded mid-upgrade

- **WHEN** the device that started the upgrade reloads its document while the server is restarting
- **THEN** once the connection identifies the server, the progress card is shown again naming the same target version and mode

#### Scenario: Progress on another device

- **WHEN** one device starts an upgrade while a second is attached to the same server
- **THEN** the second device's menu row shows the upgrade in progress and offers no upgrade action

#### Scenario: Success

- **WHEN** the connection returns and the status reports the completed move
- **THEN** the warning icon is gone and the Notifications list holds one entry saying the server is now on `5.2.0`, with no popup over the workspace

#### Scenario: Rolled back

- **WHEN** the connection returns and the status reports a rollback
- **THEN** the Notifications list holds one entry saying the upgrade failed, why, and that `5.1.1` is running again, and the warning icon remains

#### Scenario: Back on the old version without an outcome

- **WHEN** the connection returns, the status reports no upgrade, and the server still runs `5.1.1`
- **THEN** the progress card marks **Running 5.2.0** failed, saying the server is still on `5.1.1`

#### Scenario: Back on the target with an outcome already seen

- **GIVEN** a device reopened during an upgrade it started, and the success outcome was already seen before the window closed
- **WHEN** the connection returns, reporting that outcome and running `5.2.0`
- **THEN** every step is done, and the card is not left waiting on **Running 5.2.0**

#### Scenario: Back but silent

- **WHEN** the connection returns and no upgrade status arrives before the reconnect deadline
- **THEN** the progress card marks **Running 5.2.0** failed, saying the server did not report how the upgrade ended

#### Scenario: Back as an incompatible server

- **WHEN** the connection returns and the server is one this client cannot speak to
- **THEN** the progress card marks **Running 5.2.0** failed with the explanation of which side needs updating

#### Scenario: Server does not come back

- **WHEN** no status arrives from the server within the reconnect deadline
- **THEN** the progress card marks **Restarting** failed, saying the server did not come back, the Notifications list holds one entry saying so, and the window keeps its ordinary offline presentation

#### Scenario: Nothing beneath the card is usable

- **WHEN** the card is shown while the upgrade runs
- **THEN** the workspace beneath it cannot be used and the card offers no way to dismiss it

#### Scenario: Closing the finished card

- **WHEN** the upgrade has ended and the user closes the card on the device that started it
- **THEN** the card is gone and the Notifications entry remains until dismissed
