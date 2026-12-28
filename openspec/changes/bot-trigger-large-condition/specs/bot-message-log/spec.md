## MODIFIED Requirements

### Requirement: Bounded context and paginated tools

Execution briefings SHALL contain bot instructions, trigger identity/content, bounded recent message excerpts, message counts, the number of other active executions (running or waiting on the user) with bounded summaries of them, the number of queued executions, and the bot's recent failures. MCP list/search tools SHALL default to 10 items, cap at 25 items and 8 KiB of response data, and return opaque scope-bound cursors and explicit truncation. A page of a bot, trigger, execution or inbox list, another bot's included, that has rows left SHALL hold at least one item: a row too large for a page SHALL appear as its ID and size in bytes, marked as omitted, and the cursor SHALL continue after it. Message bodies, execution transcripts and attachments SHALL NOT be expanded by list tools. Detail reads SHALL support bounded continuation. Snapshot pagination SHALL not duplicate records when new messages arrive.

A briefing's context data SHALL be at most 12 KiB of JSON. Its recent messages SHALL be up to the 8 newest top-level messages, each with its author and creation time. A user-authored message SHALL carry an excerpt of up to 1 KiB and a bot post an excerpt of up to 256 bytes, both cut on UTF-8 boundaries, and each excerpt SHALL give the message's full size. The briefing SHALL give the server's current time and these counts of the bot's messages, leaving action entries out: the total, how many were posted in the last hour, and how many in the last day. It SHALL say how many recent messages it shows out of how many top-level messages there are.

A briefing SHALL close by telling the agent not to infer completion from an old execution or replay old actions from message history, and that before acting or asking the user anything it must check whether the chat already covers it, because earlier messages may hold rules that still apply, and asking something the chat already answers is a failure. A briefing SHALL NOT tell the agent to avoid reading older context.

What a session starts with about its chat and memory SHALL be bounded by the 12 KiB briefing context, the 16 KiB of pinned memories and the memory index's 200 lines or 25 KB.

#### Scenario: Large history
- **WHEN** an execution starts with thousands of messages and long bodies
- **THEN** it receives a bounded briefing and uses cursors or explicit detail reads for more context

#### Scenario: Cursor misuse
- **WHEN** a cursor is invalid or belongs to another bot, query, revision or snapshot
- **THEN** the request is refused without revealing that other scope

#### Scenario: Other executions are running
- **WHEN** an execution starts while one other execution of the same bot is running
- **THEN** its briefing states that one other execution is active, summarises it, and asks the agent to decide whether to stop it, steer it, replace it or leave it running

#### Scenario: Queued work is not counted as active
- **WHEN** an execution starts while two executions are running, one is revoked and ending, and six are queued
- **THEN** its briefing reports two active executions, summarises only those two, and reports six queued executions

#### Scenario: A long user message is not cut short
- **WHEN** an execution starts after the user posted a 700-byte message whose last words state a rule, followed by three bot posts
- **THEN** the briefing's excerpt of that user message holds all 700 bytes, and each bot post's excerpt is at most 256 bytes

#### Scenario: Counts and coverage
- **WHEN** an execution starts for a bot with 162 top-level messages, 12 of them from the last hour and 40 from the last day, and 300 action entries
- **THEN** the briefing gives a total of 162, 12 in the last hour and 40 in the last day, gives the current server time, and says it shows 8 of 162 messages

#### Scenario: Closing guidance
- **WHEN** any execution's briefing is built
- **THEN** it ends by saying to check whether the chat already covers something before acting or asking the user, that asking something the chat already answers is a failure, and it does not say to fetch older context only when needed

#### Scenario: One row is larger than a page
- **WHEN** such a list reaches a row that cannot fit a page
- **THEN** the page names it as omitted and the rows after it are still returned

### Requirement: Scoped trigger management

A live execution SHALL be able to list/search, read, create, update, delete, enable/disable, preview, test, run, reset and retry its own bot's triggers, and read their observation memory, through runtime tools. The server SHALL derive bot ownership from the execution capability. Each trigger SHALL have its own revision, which advances when its definition or blocker changes and with every trigger tool write to it that is accepted, including run, reset and retry. A refused request SHALL NOT advance it. Schedule evaluation, missed-firing counts, firing and execution status, and changes to other triggers or bots SHALL NOT advance it. Lists, reads and successful writes SHALL return it with the trigger. A write to an existing trigger SHALL require the revision the execution observed for that trigger, and a stale or repeated request SHALL be refused before changing state, cancelling pending work or launching work. Creation SHALL require no revision. Creating a trigger whose name, ignoring surrounding whitespace, another of the bot's triggers has SHALL be refused as a conflict that gives that trigger's ID, including when both are created at the same moment. The existing trigger service SHALL enforce schedule/event validation, time zone, minimum interval, trigger count and pending-firing cancellation. Run now SHALL start an independent execution.

Lists SHALL return bounded metadata without prompts, with scope/filter/revision-bound continuation and change-event cursors. Prompt detail SHALL use explicit bounded UTF-8-safe slices, with continuation invalidated by content changes. A trigger in a list, read or write answer SHALL be a summary of at most 4 KiB of JSON, so that every answer about a stored trigger, including the firing a run returns, fits the response budget however long its condition. Any text of the summary other than the name that is over 1 KiB, and further any over a smaller limit while the summary is over its size, SHALL be cut on a UTF-8 boundary and give its full size in bytes beside it. Headers over the limit SHALL be left out with their size given. `triggers_get` SHALL take a `part` of `prompt` (the default), `condition`, `gate` or `status` (health and blocker, as JSON) and return that part in the same slices: the condition as its JSON, a gate the trigger does not have as empty text, and any other value refused. A cursor SHALL continue only the part that issued it, and a change to the trigger's definition, including to text a summary cuts, SHALL invalidate it. The descriptions of `triggers_list`, `triggers_get` and `triggers_update` SHALL say that cut text and left-out headers are read in full before they are repeated in a draft.

Trigger configuration changes SHALL emit bounded incremental events without prompt bodies, including changes made through the UI.

#### Scenario: Bot creates and changes a schedule
- **WHEN** a live bot execution creates a valid trigger and later reads and updates it with that trigger's current revision
- **THEN** the same persisted trigger appears in Configure, and the scheduler follows the revised definition

#### Scenario: Stale creation or Run now retry
- **WHEN** an execution repeats a `triggers_create` request while the trigger it made still has that name, or repeats a `triggers_run` request that already succeeded
- **THEN** it fails with a conflict and creates no duplicate trigger or execution

#### Scenario: Trigger ownership and revocation
- **WHEN** an execution targets another bot's trigger or uses a revoked capability
- **THEN** the request is refused without changing either bot

#### Scenario: Large prompt and configuration changes
- **WHEN** an execution reads a trigger with a large prompt or follows a cursor after its configuration changes
- **THEN** prompt reads stay within the response budget, and stale continuation requires a fresh read

#### Scenario: Repeated creation
- **WHEN** an execution sends the same `triggers_create` request twice, one after the other or together
- **THEN** one trigger is created, and the other request fails with a conflict that gives its ID

#### Scenario: Two different creations
- **WHEN** an execution creates two triggers with different names in one turn
- **THEN** both are created

#### Scenario: Name free again
- **WHEN** an execution creates a trigger with a name whose earlier trigger was renamed or deleted
- **THEN** the trigger is created

#### Scenario: Several triggers share the name
- **WHEN** the user made two triggers with one name in Configure and an execution creates a third with it
- **THEN** the request fails with a conflict that gives the lowest of their IDs

#### Scenario: Repeated write
- **WHEN** a request to update, enable, disable, delete, run, reset or retry a trigger is repeated with the same revision after it succeeded, even if the first changed nothing
- **THEN** it is refused, nothing changes and no execution starts

#### Scenario: Test, memory, reset and retry
- **WHEN** an execution tests a condition, reads a trigger's memory, resets it with confirmation, or retries it with its current revision
- **THEN** the trigger service carries out the request and the result says what happened

#### Scenario: Large test result or memory
- **WHEN** a source test or a page of observation memory is larger than the response budget
- **THEN** the result is cut to fit, says it is truncated or where to continue, and is not refused

#### Scenario: Refused run, reset or retry
- **WHEN** a run is refused because its source is already running, a reset because it was not confirmed, or a run because the bot is disabled
- **THEN** the trigger's revision, pending work and observation memory are unchanged

#### Scenario: Other work between read and write
- **WHEN** an execution reads a trigger, then that trigger is evaluated, fires and finishes, and another trigger and another bot's trigger change, and the execution updates it with the revision it read
- **THEN** the update succeeds

#### Scenario: User edits between read and write
- **WHEN** an execution reads a trigger, the user changes its prompt in Configure, and the execution updates or deletes it with the revision it read
- **THEN** the request fails with a conflict, and the user's change and its pending firings stay

#### Scenario: Large command
- **WHEN** one of a bot's triggers has a command of 32 KiB and the execution lists and reads its triggers
- **THEN** every trigger is listed, the command is shown cut with its full size, and reading the condition part slice by slice returns the whole condition

#### Scenario: Large gate and headers
- **WHEN** a trigger has a gate and headers too long to show
- **THEN** its summary gives their sizes, and the gate and condition parts return them whole

#### Scenario: Writing a large trigger
- **WHEN** an execution creates, updates, enables or runs a trigger with a command of 32 KiB
- **THEN** the change is made and the answer says so within the response budget

#### Scenario: Cut condition written back
- **WHEN** an execution sends a summary's cut condition as a draft
- **THEN** it is refused because of the size field, and nothing is stored
