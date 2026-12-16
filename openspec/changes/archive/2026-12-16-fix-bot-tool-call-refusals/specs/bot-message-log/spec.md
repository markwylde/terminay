## ADDED Requirements

### Requirement: Runtime tool refusals explain the arguments

When a runtime tool call has unexpected or missing arguments, the refusal SHALL name every unexpected argument, up to a fixed number, and every missing one, and SHALL list the arguments the tool accepts and those it requires. The same SHALL hold for the fields of a trigger draft and its condition. Names the agent supplied SHALL be quoted and bounded in length and number. A tool the execution has no permission to use SHALL be refused before its arguments are examined. Nothing SHALL change when a call is refused.

#### Scenario: Wrong argument name
- **WHEN** an execution calls `triggers_get` with `id` instead of `triggerId`
- **THEN** the refusal names `id` as unexpected, `triggerId` as missing, and lists the accepted arguments

#### Scenario: Missing key
- **WHEN** an execution calls `chat_post` with only `text`
- **THEN** the refusal names `key` as missing and lists the accepted and required arguments, and nothing is posted

#### Scenario: Wrong draft field
- **WHEN** an execution calls `triggers_create` with a draft that has `text` instead of `prompt`
- **THEN** the refusal names `text` as unexpected and lists the draft's accepted fields, and no trigger is created

#### Scenario: Wrong condition
- **WHEN** an execution creates, updates, previews or tests a condition with an unexpected field, a missing field, or an unknown or missing `kind`
- **THEN** the refusal names the problem and lists the accepted fields or kinds, and no source executes

#### Scenario: Oversized argument names
- **WHEN** a call has many unexpected arguments with very long names
- **THEN** the refusal stays bounded

#### Scenario: Inspect tool without permission
- **WHEN** a bot that may not inspect other bots calls an inspect tool with wrong arguments
- **THEN** the refusal is the permission refusal and names no argument

### Requirement: Everyday runtime tools are loaded up front

The runtime tool list SHALL mark `chat_post`, `chat_get`, `chat_list`, `triggers_list`, `triggers_get`, `triggers_create`, `triggers_update`, `triggers_delete`, `triggers_enable` and `outcome_report` so that an agent client that defers tool definitions and honours the mark loads theirs at the start. The mark SHALL NOT change which tools an execution may call.

#### Scenario: Tools are listed
- **WHEN** an execution's agent lists the runtime tools
- **THEN** those ten tools carry the load-up-front mark and the others do not

## MODIFIED Requirements

### Requirement: Scoped trigger management

A live execution SHALL be able to list/search, read, create, update, delete, enable/disable, preview, test, run, reset and retry its own bot's triggers, and read their observation memory, through runtime tools. The server SHALL derive bot ownership from the execution capability. Each trigger SHALL have its own revision, which advances when its definition or blocker changes and with every trigger tool write to it that is accepted, including run, reset and retry. A refused request SHALL NOT advance it. Schedule evaluation, missed-firing counts, firing and execution status, and changes to other triggers or bots SHALL NOT advance it. Lists, reads and successful writes SHALL return it with the trigger. A write to an existing trigger SHALL require the revision the execution observed for that trigger, and a stale or repeated request SHALL be refused before changing state, cancelling pending work or launching work. Creation SHALL require no revision. Creating a trigger whose name, ignoring surrounding whitespace, another of the bot's triggers has SHALL be refused as a conflict that gives that trigger's ID, including when both are created at the same moment. The existing trigger service SHALL enforce schedule/event validation, time zone, minimum interval, trigger count and pending-firing cancellation. Run now SHALL start an independent execution.

Lists SHALL return bounded metadata without prompts, with scope/filter/revision-bound continuation and change-event cursors. Prompt detail SHALL use explicit bounded UTF-8-safe slices, with continuation invalidated by content changes. Trigger configuration changes SHALL emit bounded incremental events without prompt bodies, including changes made through the UI.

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
