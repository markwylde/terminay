## ADDED Requirements

### Requirement: Bot Chat recovers from failed message event reads

When Chat has loaded its history, a failed read prompted by a message event SHALL keep the affected message as last read unless the server confirms it is gone. Chat SHALL retry unfinished events on the next message refresh or reconnect. Chat SHALL offer Reload messages while waiting for the failed update to recover. A response from a replaced connection SHALL leave the active connection's chat history and progress intact.

#### Scenario: A dropped edit read is replayed

- **WHEN** a bot edits a displayed message and the connection fails while Chat reads the edit
- **THEN** the displayed text stays in Chat, and the edit appears after reconnecting

#### Scenario: A dropped read of a new post is replayed

- **WHEN** a bot posts a message and the connection fails while Chat first reads it
- **THEN** the message appears after reconnecting

#### Scenario: A failed read of a thread summary is replayed

- **WHEN** a thread change prompts Chat to refresh the displayed root and that read fails
- **THEN** the root stays visible, and when Chat next reads its events successfully, the thread summary updates and the message read alert clears

#### Scenario: Chat reloads after a failed read

- **WHEN** Chat reports a failed message read and the user chooses Reload messages
- **THEN** Chat reads the current messages and clears the alert when the read succeeds

#### Scenario: Chat confirms a message is gone

- **WHEN** an event prompts Chat to read a message and the server confirms it cannot find that message
- **THEN** Chat removes the message if it was visible and continues reading subsequent events

#### Scenario: A read from the old connection finishes late

- **WHEN** an outstanding read from a replaced connection finishes after Chat has caught up on the new connection
- **THEN** Chat keeps the newer message and continues from the new connection's progress
