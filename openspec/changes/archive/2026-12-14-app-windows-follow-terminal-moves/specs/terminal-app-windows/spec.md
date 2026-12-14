## ADDED Requirements

### Requirement: A window follows its terminal to another project

When a terminal moves to another project, each of its windows SHALL move with it: the window's project SHALL become the terminal's new project, its stored record SHALL be rewritten, and clients SHALL be told the windows changed. The client that controls the terminal under its new project SHALL speak for its windows: messages, attachments, model context, view requests and mirror recordings.

#### Scenario: The controller speaks for a moved terminal's window

- **WHEN** a terminal with an open window moves from project A to project B and the client controlling it takes control under project B
- **THEN** a message from that window is typed into the terminal, its model context is accepted, and a mirror recording it publishes is accepted

#### Scenario: A moved window is restored under its new project

- **WHEN** a terminal with a window moves to project B and the server is restarted with that terminal kept
- **THEN** the window's stored record names project B and the window is restored under project B

### Requirement: A move ends work a window began for the old project

When a terminal moves to another project, nothing a window began under the old project SHALL complete under the new one: an attachment upload under way SHALL be abandoned and leave no partial file, a message waiting for approval SHALL NOT be typed, a running view request SHALL get no answer, held view responses and unsent model context SHALL be dropped, and a Window Messages grant for the terminal SHALL end.

#### Scenario: An upload under way is abandoned

- **WHEN** the controlling client has begun a window message with an attachment whose files are still arriving and the terminal moves to another project
- **THEN** the upload is abandoned, its partial files are removed, and the window can send a new message once the client controls the terminal under the new project

#### Scenario: A message waiting for approval is not typed

- **WHEN** a window message is waiting for Window Messages approval and the terminal moves to another project
- **THEN** the message fails and nothing is typed into the terminal

#### Scenario: A terminal's grant does not follow it

- **WHEN** the person allowed a window's messages for the terminal and the terminal then moves to another project
- **THEN** the next message from the window asks again, under the new project

### Requirement: A moved window leaves the old project's boundary

A client whose boundary admits a moved terminal's old project but not its new one SHALL NOT see the terminal's windows. The server SHALL stop relaying the terminal's mirror to every connection the new boundary does not admit, whether or not the terminal has a window at the time of the move, and SHALL keep relaying it to watchers the new boundary admits.

#### Scenario: A client bound to the old project loses the window

- **WHEN** a terminal with a window moves from project A to project B while a client bound to project A watches its mirror and an unbound client watches it too
- **THEN** the project A client receives no further mirror data and can no longer list the window, the unbound client keeps receiving the mirror, and a client bound to project B can list the window
