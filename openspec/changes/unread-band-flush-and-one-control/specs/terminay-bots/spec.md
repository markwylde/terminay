## MODIFIED Requirements

### Requirement: Unread threads band

While one or more threads among the messages Chat has loaded are marked new on this device, the chat SHALL show a band pinned to the top of its message area, flush with the area's top edge and as wide as it, visible however far the transcript is scrolled, with no transcript showing above it. The band SHALL say how many such threads there are ("1 thread with new replies", "3 threads with new replies"), and those words SHALL be its only control: pressing them SHALL open the earliest of those threads in the thread panel and bring its message into view. The band SHALL offer no other action; clearing every unread is in the bot's menu. Opening a thread by any means SHALL stop it being marked new on this device. The band SHALL be announced politely to assistive technology when it appears or its count changes, and SHALL go when no such thread is left.

#### Scenario: Two threads with new replies

- **WHEN** a bot replies in two threads while the user is elsewhere, and the user then opens Chat
- **THEN** a band at the top of the message area says "2 threads with new replies", and stays flush with the top of the message area while the user scrolls

#### Scenario: Opening the next thread

- **WHEN** the user presses the words "2 threads with new replies" on the band
- **THEN** the earlier of the two threads opens beside the chat, its reply bar is no longer marked new, and the band says "1 thread with new replies"

#### Scenario: One control

- **WHEN** the band is shown
- **THEN** it has exactly one button, named by its count, and no Open or Mark all read

#### Scenario: A reply read as it arrives

- **WHEN** the user is reading at the bottom of Chat and the bot replies in a thread
- **THEN** that thread is not marked new and no band appears

#### Scenario: No new threads

- **WHEN** no thread in Chat has a reply this device has not read
- **THEN** no band is shown
