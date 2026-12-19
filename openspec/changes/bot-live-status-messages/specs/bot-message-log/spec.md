## MODIFIED Requirements

### Requirement: Scoped runtime MCP
Runtime tools SHALL be bound to a live server-authenticated bot and execution. They SHALL offer message list/search/get/post, editing the calling bot's own messages (see bot-live-messages), execution list/get/post/stop/replace, a read of an execution's runner output and recent activity, incremental events, management of the calling bot's triggers, and management of the calling bot's banner (see bot-banner). They SHALL grant no project, terminal or host path authority, and no authority over another bot except the read-only inspection that the bot-inspection contract permits, posts in another bot's channel under Posting in another bot's channel, and a mention execution's one-thread grant under the bot-mentions contract. Request/response sizes, waits and execution concurrency SHALL be bounded. Revoked or terminal executions SHALL not post or mutate state. Retry-safe mutations SHALL accept idempotency keys.

#### Scenario: Execution revoked
- **WHEN** a stopped execution retries a chat post
- **THEN** it is refused and no late user-facing success message appears

#### Scenario: Shell after revocation
- **WHEN** a replaced or stopped execution runs a shell command or desktop tool before its process group has ended
- **THEN** the command or tool is refused because the execution capability is no longer live

#### Scenario: Banner tools are offered
- **WHEN** a live execution lists its runtime tools
- **THEN** `banner_get`, `banner_set`, `banner_data` and `banner_clear` are among them, bound to its own bot

### Requirement: Everyday runtime tools are loaded up front

The runtime tool list SHALL mark `chat_post`, `chat_edit`, `chat_get`, `chat_list`, `triggers_list`, `triggers_get`, `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable` and `outcome_report` so that an agent client that defers tool definitions and honours the mark loads theirs at the start. The mark SHALL NOT change which tools an execution may call.

#### Scenario: Tools are listed
- **WHEN** an execution's agent lists the runtime tools
- **THEN** those eleven tools carry the load-up-front mark and the others do not

### Requirement: Top-level is for news not tied to a message

The briefing of an execution with no trigger message SHALL say that top-level is right for unprompted news not tied to any message, such as something a scheduled trigger found or a new failure, and that a report on work a user message started belongs in that message's thread. It SHALL also say that work the bot started itself gets one top-level message that later runs keep current, as bot-live-messages requires, and not a top-level message for each step. Every briefing SHALL add that, when unsure, the agent prefers the thread of the message that caused the work. The `chat_post` description SHALL agree with the briefing.

#### Scenario: Scheduled trigger
- **WHEN** a scheduled trigger starts an execution with no trigger message
- **THEN** its briefing says top-level is right for unprompted news not tied to a message, and that a report on work a user message started goes in that message's thread

#### Scenario: Unsure
- **WHEN** any execution starts
- **THEN** its briefing says that, when unsure, the agent prefers the thread of the message that caused the work

#### Scenario: Tool description
- **WHEN** an agent reads the `chat_post` description
- **THEN** it says a reply to a user message goes in that message's thread and top-level is for news not tied to any message

#### Scenario: Work a schedule started
- **WHEN** a scheduled trigger's execution is briefed
- **THEN** its briefing says work the bot started itself gets one top-level message kept current with `chat_edit`, not one for each step
