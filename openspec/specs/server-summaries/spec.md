# server-summaries Specification

## Purpose

What an exposed server tells a paired device that lists it without opening it: a few counts, percentages, states and bot names over one short-lived connection, the limits of that connection, and how a client checks an answer it cannot trust.

## Requirements

### Requirement: A paired device can ask for a summary

An exposed server SHALL answer `/api/summary` on the bootstrap `api` lane of an authenticated WebRTC peer. Every request SHALL name the summary version it wants, and one the server does not provide SHALL be refused. The first request on a peer SHALL spend a connection ticket issued to that peer. Later requests on the same peer SHALL need no further ticket, and one made while another is unanswered SHALL be refused. Answering SHALL send no workspace bundle and no host context, and SHALL open no application connection. Embedded and standalone servers SHALL answer alike.

#### Scenario: First request

- **WHEN** a paired device proves its key on a new peer and sends `/api/summary` with the ticket it received
- **THEN** the server answers with a summary, and no bundle byte, host context or application frame is sent

#### Scenario: Fresh figures on the same peer

- **WHEN** that device asks again on the same peer
- **THEN** it receives a new summary without another ticket

#### Scenario: Unknown version

- **WHEN** a request names no version, or one the server does not provide
- **THEN** it is refused, saying the version is not supported

#### Scenario: Revoked device

- **WHEN** a revoked device asks for a summary
- **THEN** it receives none

#### Scenario: Embedded server

- **WHEN** a paired device asks an exposed Desktop server for a summary
- **THEN** it answers as a standalone server does

#### Scenario: No ticket

- **WHEN** a peer asks for a summary first with no ticket, a spent one, or one issued to another peer
- **THEN** the request fails and nothing about the server is disclosed

### Requirement: A summary connection can do nothing else

A peer SHALL become a summary peer as its ticket is spent, before any figure is read. A summary peer SHALL be refused every request other than `/api/summary`, including application authentication, for the rest of its life. A peer that has authenticated an application SHALL be refused a summary. An invited peer SHALL be refused a summary.

#### Scenario: Summary peer asks for the workspace

- **WHEN** a peer that received a summary presents a valid ticket on the control lane
- **THEN** application authentication is refused, the ticket is spent, and no workspace attaches

#### Scenario: Both at once

- **WHEN** a peer sends a summary request and an application authentication together, each with a valid ticket
- **THEN** the first to be handled decides what the peer is and the other is refused

#### Scenario: Workspace peer asks for a summary

- **WHEN** a peer with an attached workspace requests `/api/summary`
- **THEN** the request is refused and the workspace stays attached

#### Scenario: Summary peer asks for an invite

- **WHEN** a peer that received a summary requests `/api/invites/start`
- **THEN** the request is refused and no invite is minted

### Requirement: A summary connection is not a connected device

A summary connection SHALL NOT be listed or counted as a connected device, SHALL NOT count towards a device's window limit, SHALL NOT replace or close any of the device's windows, and SHALL raise no connection notification or automation trigger.

#### Scenario: Workspace open on the same device

- **WHEN** a device with an open workspace window also asks for a summary
- **THEN** the window stays connected and the connected device count does not change

#### Scenario: Device at its window limit

- **WHEN** a device already has as many windows open as it may
- **THEN** it still receives a summary, and no window closes

#### Scenario: Connection automation

- **WHEN** a device with no window open asks for a summary
- **THEN** no automation that runs when a remote device connects is started

### Requirement: Summary connections are bounded

A server SHALL hold at most one summary connection per device, the newest replacing the older, and at most 16 in all, refusing further ones. These limits SHALL cover every way the server is exposed together. It SHALL close a summary connection that has asked for nothing for 30 seconds, and SHALL close a device's summary connection when the device is revoked and all of them when exposure stops. An admitted summary connection SHALL NOT hold a handshake slot. A server confined to a pinned range of ICE ports SHALL close each summary connection once it has answered, so that summaries leave the range to workspaces.

#### Scenario: Client goes away silently

- **WHEN** a client stops asking without closing its peer
- **THEN** the server closes the peer 30 seconds after its last request

#### Scenario: Same device asks from a second page

- **WHEN** a device opens a second summary connection
- **THEN** the first closes and the second is answered

#### Scenario: Seventeenth device

- **WHEN** 16 devices hold summary connections and another asks
- **THEN** it is refused and the 16 stay connected

#### Scenario: Pinned ports

- **WHEN** a server with a pinned range of ICE ports answers a summary
- **THEN** it closes that connection, and a workspace can use the ports

#### Scenario: Device revoked

- **WHEN** a device is revoked while it holds a summary connection
- **THEN** that connection closes and the device receives no further summary

#### Scenario: Handshake slots stay free

- **WHEN** four devices hold summary connections
- **THEN** another device can still complete a handshake and open its workspace

### Requirement: Summary contents

A summary SHALL be one JSON object of version 1 with these fields and no others: CPU use as a whole percentage; memory and disk as used and total bytes; the number of open projects; the number of busy terminals; the number of active workflows, with at most 12 shown as steps done, steps in total, and `running` or `needs-you`; and the number of running bots, with at most 12 shown as a name and `working` or `needs-you`. A figure the host cannot read SHALL be null. The message that carries it SHALL be at most 4096 bytes. It SHALL contain no workflow title, project name, terminal title, path, image, or free text, and no total number of terminals.

#### Scenario: Busy server

- **WHEN** a server has 4 projects, 3 terminals working, 3 active workflows and 3 running bots
- **THEN** its summary holds those counts, each shown workflow's progress and state, and each shown bot's name and state

#### Scenario: More than twelve

- **WHEN** 20 workflows are active
- **THEN** the count is 20 and 12 are shown, those that need the user first

#### Scenario: Many running bots

- **WHEN** 15 bots are running and 2 of them wait for the user
- **THEN** the count is 15 and 12 are shown, those 2 first

#### Scenario: Long bot name

- **WHEN** a running bot's name is longer than 40 Unicode characters or contains control or bidirectional formatting characters
- **THEN** the summary holds the name without those characters, cut to 40 without splitting one

### Requirement: What a summary counts

A terminal SHALL count as busy while its activity is working. A workflow SHALL count as active once a step has started, until it is finished or its owner has ended, and SHALL be `needs-you` while a step has failed or needs input. A skipped step SHALL count as done. A bot SHALL count as running while it has work queued, running or waiting for the user, and SHALL be `needs-you` while any of it waits for the user. A bot's own background work after a message SHALL NOT count. The space in which automations run their terminals SHALL NOT be counted, nor anything in it.

#### Scenario: Terminal at a prompt

- **WHEN** a terminal is idle at its shell prompt
- **THEN** it is not counted

#### Scenario: Workflow between steps

- **WHEN** a workflow has one step done, none running and more to do
- **THEN** it is active and `running`

#### Scenario: Workflow not started, finished or ended

- **WHEN** a workflow has no step started, has every step done or skipped, or its terminal has ended
- **THEN** it is not counted

#### Scenario: Bot remembering

- **WHEN** a bot's only work is updating its memory after a message
- **THEN** it is not counted

#### Scenario: Background automation

- **WHEN** an automation runs a terminal in the automation space
- **THEN** neither its project nor its terminal is counted

### Requirement: Host figures are read only when asked for

A server SHALL read CPU, memory and disk for summaries only while answering one, and SHALL read them at most once every 5 seconds however many devices ask. CPU use SHALL describe the last minute at most. Disk SHALL describe the volume that holds the server's data. A figure that cannot be read, or not within 2 seconds, SHALL be null and SHALL NOT fail the rest of the summary, and a read still pending SHALL NOT be started again.

#### Scenario: Nobody asks

- **WHEN** no device has asked for a summary
- **THEN** the server reads no host figure for summaries and holds no timer for them

#### Scenario: First request after an hour

- **WHEN** a device asks an hour after the last summary
- **THEN** CPU use is measured afresh and is not an average of that hour

#### Scenario: Volume that does not answer

- **WHEN** reading disk space hangs
- **THEN** the summary arrives with a null disk, and later requests start no second read of it

#### Scenario: Several devices ask together

- **WHEN** three devices ask within 5 seconds
- **THEN** the host is read once and all three receive the same figures

#### Scenario: Disk cannot be read

- **WHEN** reading disk space fails
- **THEN** the summary has a null disk and every other field

### Requirement: A client checks a summary before using it

A client SHALL treat a summary as untrusted. It SHALL discard a message larger than 4096 bytes, and one that is not text, and close that connection. It SHALL accept only the known fields with their exact types, whole numbers from zero that are exactly representable, CPU no greater than 100, totals above zero, use and steps done no greater than their total, and lists no longer than 12 or than the count they belong to, and SHALL reject the whole summary when any part fails. It SHALL remove control and bidirectional formatting characters from bot names and cut them to 40 characters, showing "Bot" for one with nothing left. It SHALL show values as text and drawings it makes itself, never as markup, addresses or images supplied by the server.

#### Scenario: One wrong field

- **WHEN** a server sends a summary whose memory use exceeds its total, or with an extra field, another version, a CPU of 101, a total of zero, or more bots shown than running
- **THEN** the client uses none of it

#### Scenario: Oversized answer

- **WHEN** a server answers with more than 4 KB
- **THEN** the client discards it unread and closes the connection

#### Scenario: Markup in a bot name

- **WHEN** a bot is named `<img src=x onerror=alert(1)>`
- **THEN** the client shows those characters as text and draws a critter from them
