## ADDED Requirements

### Requirement: A reply bar says whether it is new

A reply bar SHALL be marked new when the thread's latest bot reply was posted after this device's read position for that bot, until that thread is opened on this device. A reply bar marked new SHALL show its reply count in the accent colour, bold, followed by "· new". A reply bar not marked new SHALL show its count in the secondary text colour at normal weight, like the time beside it.

#### Scenario: A new reply bar

- **WHEN** the bot posts two replies in thread M while the user is away
- **THEN** M's reply bar reads "2 replies · new" in the accent colour, bold

#### Scenario: A read thread is plain

- **WHEN** the user opens thread M, then closes it
- **THEN** M's reply bar shows its count in the secondary text colour at normal weight, with no "new"

## MODIFIED Requirements

### Requirement: Reply in thread

Each top-level message in Chat SHALL offer **Reply in thread**, both as the toolbar's **Reply** action and as an item of its message menu after Quote. A reply SHALL NOT offer Reply in thread. A root with replies SHALL show a reply bar beneath it naming who has replied, the reply count and when the latest reply was posted; activating the reply bar SHALL open that thread. Thread replies SHALL NOT appear in the main stream, and the unread divider SHALL count top-level messages only.

#### Scenario: Start a thread from the hover action

- **WHEN** the user points at a bot message and activates Reply in thread
- **THEN** the thread panel opens for that message
- **AND** its composer does not have focus

#### Scenario: Reply bar

- **WHEN** a root has three replies, the latest from the bot five minutes ago
- **THEN** the reply bar under it shows the bot's avatar, "3 replies" and the latest reply's time

#### Scenario: New replies while away

- **WHEN** the bot replies in thread M while the user is on another screen, and the user then opens Chat
- **THEN** M's reply bar is marked new, reading "1 reply · new" in the accent colour, and the main stream gains no message for the reply

#### Scenario: Only the user replied since

- **WHEN** thread M's only bot reply is older than this device's read position and the user has replied since
- **THEN** M's reply bar is not marked new
