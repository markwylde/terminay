## MODIFIED Requirements

### Requirement: Scoped runtime MCP
Runtime tools SHALL be bound to a live server-authenticated bot and execution. They SHALL offer message list/search/get/post, execution list/get/post/stop/replace, a read of an execution's runner output and recent activity, incremental events, management of the calling bot's triggers, and management of the calling bot's banner (see bot-banner). They SHALL grant no project, terminal or host path authority, and no authority over another bot except the read-only inspection that the bot-inspection contract permits, posts in another bot's channel under Posting in another bot's channel, and a mention execution's one-thread grant under the bot-mentions contract. Request/response sizes, waits and execution concurrency SHALL be bounded. Revoked or terminal executions SHALL not post or mutate state. Retry-safe mutations SHALL accept idempotency keys.

#### Scenario: Execution revoked
- **WHEN** a stopped execution retries a chat post
- **THEN** it is refused and no late user-facing success message appears

#### Scenario: Shell after revocation
- **WHEN** a replaced or stopped execution runs a shell command or desktop tool before its process group has ended
- **THEN** the command or tool is refused because the execution capability is no longer live

#### Scenario: Banner tools are offered
- **WHEN** a live execution lists its runtime tools
- **THEN** `banner_get`, `banner_set`, `banner_data` and `banner_clear` are among them, bound to its own bot

## ADDED Requirements

### Requirement: A banner action's message records its origin
A user message posted by a banner action SHALL be a user-authored message: it starts a fresh execution, it is shown with the user's name and avatar, and the briefing presents it as the user's message. It SHALL also record its origin: the banner action's id, its label and the values the page sent. Only the server's banner action path SHALL set an origin; a posted message SHALL NOT carry one. Chat SHALL show "from banner" beside the message's time. Runtime message reads SHALL include the origin.

#### Scenario: A banner message in chat
- **WHEN** a banner action posts "Solve issue #879"
- **THEN** chat shows it as the user's message, with "from banner" beside its time

#### Scenario: The bot reads the origin
- **WHEN** the execution started by that message reads it with `chat_get`
- **THEN** the message shows the user as author and the banner action `solve`, its label and its values as its origin

#### Scenario: A client cannot forge the origin
- **WHEN** a client posts a message with an `origin` field through the chat post operation
- **THEN** the message is stored without an origin
