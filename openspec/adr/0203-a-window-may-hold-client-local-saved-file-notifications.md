# ADR-0203: A window may list client-local saved-file notifications beside the published ones

Status: accepted, supersedes ADR-0100 and ADR-0061 in part
Date: 2026-12-13
Supersedes: ADR-0100-a-notification-belongs-to-one-terminal-or-one-bot (decision 1, only so far as a saved-file notification has neither a terminal nor a bot owner; every other decision continues). ADR-0061 (decision 4, only so far as a window derives its own saved-file notifications; every other decision continues)

## Context

After a user saves a message attachment on Terminay Desktop, they want a way back to the file: show it in the file manager, or open it. The Notifications list is where the user asked for this. ADR-0100 says a notification belongs to one terminal or one bot, and ADR-0061 says clients do not derive notifications and only show what the server's manager has published. A save, though, is an event of one window on one device. Its only handle is a host token bound to that window's document (ADR-0202), which no server and no other client can use.

## Decision

1. **A saved-file notification is owned by the window that saved the file.** The window's client derives it when a kept host save commits. It is never sent to a server, never published to another client or window, and never persisted.
2. **It is listed and counted with the published notifications.** It is listed after the finished terminal rows, and it counts toward the header number, so it also counts toward the application badge. It is dismissed locally, which releases its host token and tells no server.
3. **The window holds at most 20.** The oldest is dropped first, together with its token.

## Alternatives rejected

- **A separate toast or download shelf.** The user asked for the notification list, and a second surface would split where things to come back to live.
- **A server-owned notification.** The server cannot reveal or open a file on one device, and other clients could not act on the row.

## Consequences

- The header number can include rows that only this window shows.
- A new kind of client-local notification needs its own ADR. This exception covers only saved files.
