## MODIFIED Requirements

### Requirement: Scoped runtime MCP
Runtime tools SHALL be bound to a live server-authenticated bot and execution. They SHALL offer message list/search/get/post, editing the calling bot's own messages (see bot-live-messages), execution list/get/post/stop/replace, a read of an execution's runner output and recent activity, incremental events, management of the calling bot's triggers, management of the calling bot's banner (see bot-banner), and management of the workflows the calling bot owns (see bot-workflows). They SHALL grant no project, terminal or host path authority, and no authority over another bot except the read-only inspection that the bot-inspection contract permits, posts in another bot's channel under Posting in another bot's channel, and a mention execution's one-thread grant under the bot-mentions contract. Request/response sizes, waits and execution concurrency SHALL be bounded. Revoked or terminal executions SHALL not post or mutate state. Retry-safe mutations SHALL accept idempotency keys.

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

The runtime tool list SHALL mark `chat_post`, `chat_edit`, `chat_get`, `chat_list`, `triggers_list`, `triggers_get`, `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable`, `outcome_report`, `workflows_create`, `workflows_step` and `workflows_list` so that an agent client that defers tool definitions and honours the mark loads theirs at the start. The mark SHALL NOT change which tools an execution may call.

#### Scenario: Tools are listed
- **WHEN** an execution's agent lists the runtime tools
- **THEN** those fourteen tools carry the load-up-front mark and the others do not
