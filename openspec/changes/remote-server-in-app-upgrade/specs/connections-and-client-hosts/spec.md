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

Choosing **Upgrade server…** SHALL open a confirmation in the host's in-page window frame. The confirmation names the server, its running version, and the available version, and says the connection drops briefly while terminals keep running. When the server offers the recreate mode, the confirmation SHALL offer both modes with in-place preselected, and SHALL say beside recreate that it ends every terminal on that server. Nothing SHALL be sent until the user confirms. While the request is outstanding the confirmation SHALL show that it is starting. A refusal SHALL stay in the confirmation with its reason, and no progress SHALL be shown for it.

Once the server accepts, or the reply is lost to the server's restart, a progress card SHALL replace the confirmation. The card is titled with the server's name and lists the steps in order: **Starting the upgrade**, **Installing** the target version, **Restarting** the server (**Recreating the container** in the recreate mode), and **Running** the target version. Each step SHALL show waiting, running, done, or failed. Until the upgrade ends exactly one step SHALL be running; once it ends none SHALL be. The client SHALL NOT poll for the steps. The card SHALL be drawn centred over the whole window, SHALL be modal while shown, SHALL NOT move when the connection drops or returns, and SHALL be exposed to assistive technology as a status region. The card SHALL be held by the window rather than by one connection's workspace.

While the window's connection is down during a followed upgrade, the client SHALL show **Restarting** running. The card SHALL stand in place of the reconnecting overlay's stall or connection-lost text, and the connection's status SHALL read "Restarting for upgrade…" rather than "Reconnecting…". While an upgrade is in progress, the server's menu row SHALL name the running step on every attached client, and the upgrade action SHALL be unavailable on all of them. The card SHALL offer nothing to dismiss it before the upgrade ends. On the device that started the upgrade, the card SHALL keep its final state until the user closes it; on any other device it SHALL be removed when the upgrade ends. The client SHALL tell each ending once as an entry in the header Notifications list, kept until dismissed, and SHALL NOT open a popup over the workspace on a device whose card is not already showing.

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
- **THEN** the second device shows the same modal progress card from **Installing** onwards, offers no upgrade action, and removes the card when the upgrade ends, leaving the outcome in its Notifications list

#### Scenario: Success

- **WHEN** the connection returns and the status reports the completed move
- **THEN** the progress card shows every step done and names `5.2.0`, the warning icon is gone, and the Notifications list holds one entry saying the server is now on `5.2.0`

#### Scenario: Rolled back

- **WHEN** the connection returns and the status reports a rollback
- **THEN** the progress card marks **Running 5.2.0** failed with the reason and says `5.1.1` is running again, the Notifications list holds one matching entry, and the warning icon remains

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
