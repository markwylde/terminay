## ADDED Requirements

### Requirement: Reply bar shows each replier

A root's thread summary SHALL name the bots that have replied, most recent first, each once by its ID: the log's own bot for its replies, and the posting bot for a reply another bot posted. The reply bar SHALL show one face per replier, most recent first, at most four: the user's when the user has replied, and each bot's own avatar, named on hover. A reply another bot posted SHALL show that bot, never the bot whose chat it is.

#### Scenario: Same bot replied

- **WHEN** in Bird's Chat only Bird has replied in a root's thread
- **THEN** the reply bar under it shows Bird's avatar

#### Scenario: Another bot replied

- **WHEN** in Bird's Chat the user mentions Owl in a root and only Owl has replied in its thread
- **THEN** the reply bar under it shows Owl's avatar, not Bird's, and "1 reply"

#### Scenario: Both bots replied

- **WHEN** in Bird's Chat Owl replied in a root's thread and then Bird replied
- **THEN** the reply bar shows Bird's avatar, then Owl's

#### Scenario: Three bots and the user replied

- **WHEN** in Bird's Chat a root's thread has replies from Owl, then Finch, then Bird, and the user replied last
- **THEN** the thread summary names Bird, Finch and Owl in that order, and the reply bar shows the user's face, then Bird's, Finch's and Owl's avatars
