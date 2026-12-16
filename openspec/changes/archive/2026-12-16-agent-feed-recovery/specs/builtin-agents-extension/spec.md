## ADDED Requirements

### Requirement: Harnesses become live independently

The extension SHALL report a harness pending until its `ready` fires and failed when its launch or its provider's start fails. A harness that is slow, hung, or failed SHALL NOT delay, remove, or restart another harness's sessions. A harness SHALL have at most one library instance in flight: it SHALL NOT be launched again until its previous instance has stopped, and that wait SHALL NOT delay another harness. Receiving the enabled set again SHALL relaunch an enabled harness that is not running.

#### Scenario: Antigravity never becomes ready
- **WHEN** Antigravity hangs during start and Claude Code becomes ready
- **THEN** Claude Code sessions and their later changes are published and Antigravity stays pending

#### Scenario: Harness fails to start
- **WHEN** Grok's provider fails during start
- **THEN** Grok is reported failed, the other harnesses stay live, and receiving the enabled set again relaunches only Grok

#### Scenario: Harness stops after publishing
- **WHEN** a live harness's library instance is stopped or fails as a whole
- **THEN** its sessions are removed and it is pending or failed, and an event from the old instance is ignored

#### Scenario: Provider error while live
- **WHEN** a live harness emits a provider error
- **THEN** a diagnostic is recorded and the harness stays live

#### Scenario: Restart while a start is in flight
- **WHEN** the source is cancelled and started again while Antigravity is still starting
- **THEN** Claude Code becomes live again at once and no second Antigravity instance runs until the first has stopped

## MODIFIED Requirements

### Requirement: Detection is delegated to all-your-agents

The built-in agents extension (`com.terminay.builtin-agents`, package `terminay-builtin-agents`) SHALL detect sessions only through `@markwylde/all-your-agents`. It SHALL pin an exact library version and run one library instance per enabled harness, each built from that harness's built-in provider. It SHALL contain no journal parser, process matcher, status inference, or timer-driven check of its own. The extension SHALL launch the library when its session source starts, SHALL resolve that start without waiting for any harness to catch up, SHALL stop every instance when the source is cancelled, and SHALL NOT poll.

#### Scenario: Status comes from the library

- **WHEN** the library reports a session status change
- **THEN** the extension publishes that status and derives none of its own

#### Scenario: Source cancelled

- **WHEN** agent status is switched off or the extension is disabled
- **THEN** every library instance is stopped and every file and process watch it held is released

### Requirement: Supported harnesses

The extension SHALL declare one session source with six harnesses. Each harness SHALL map to exactly one library provider:

| Harness | Library provider |
|---|---|
| Claude Code | `claude-code` |
| Codex | `codex-cli` |
| Grok | `grok-build` |
| oh-my-pi | `oh-my-pi` |
| Antigravity | `antigravity-cli` |
| OpenCode | `opencode` |

The library SHALL be started with only the providers whose harness is switched on. A change to the enabled set SHALL stop only the harnesses switched off, removing their sessions, and launch only the enabled harnesses that are not running. A session for a provider the extension does not map SHALL NOT be published.

#### Scenario: Only enabled harnesses run

- **WHEN** Grok is switched off
- **THEN** no Grok provider runs and no Grok session is published

#### Scenario: Harness switched back on

- **WHEN** Grok is switched back on
- **THEN** the Grok provider is launched, live Grok sessions are published, and other harnesses' sessions are unchanged

#### Scenario: Antigravity session observed

- **WHEN** the Antigravity harness is switched on and `agy` runs in a Terminay terminal
- **THEN** the library reports the session through its `antigravity-cli` provider and the extension publishes it under the Antigravity harness

#### Scenario: OpenCode session observed

- **WHEN** the OpenCode harness is switched on and `opencode` runs a turn in a Terminay terminal
- **THEN** the library reports the session through its `opencode` provider and the extension publishes it under the OpenCode harness

### Requirement: Library sessions map to bounded snapshots

The extension SHALL publish only live library sessions: those with a `pid`. Each snapshot SHALL carry:

- the library session id and the mapped harness
- `pid` and `cwd`
- the effective title and `model`
- `status` and `waitingFor`, except that a library `waiting` whose `waitingFor` is `shell`, `monitor`, `task`, or `subagent` — a turn that ended while background work it started is still running — SHALL be `running` with no `waitingFor`, because no user input is requested
- the current tool name, the last-turn outcome and end time, and the bounded `activity.error`
- the session's subagents, each with its id, parent id, type, title, and status

The last-turn end time SHALL be published in whole epoch milliseconds: a library end time with a fractional part SHALL be rounded down to the millisecond. An end time that is not a finite number, or that rounds down to a value below zero or above the largest safe integer, SHALL be omitted from the snapshot rather than published, so that no library timestamp can make the host refuse a publication.

`session:create`, `session:open`, `session:status`, `session:update`, `session:activity`, `subagent:start`, and `subagent:end` SHALL publish an upsert. `session:close` SHALL publish a removal. The source SHALL publish one empty reset when it starts. A harness's catch-up events SHALL be collected, and the live sessions they leave published as upserts when that harness's `ready` fires. Transcript, event-stream, and raw record content SHALL never be published. A library `error` event SHALL be reported as a typed extension diagnostic without paths or conversation content, and SHALL NOT stop the source.

#### Scenario: Catch-up at start

- **WHEN** a harness starts with three live sessions and then emits `ready`
- **THEN** the extension publishes those three sessions

#### Scenario: Session waits on a background shell

- **WHEN** the library reports a session `waiting` with `waitingFor` `shell`
- **THEN** the extension publishes it as `running` with no `waitingFor`

#### Scenario: Session closes

- **WHEN** the library emits `session:close`
- **THEN** the extension publishes a removal for that session id

#### Scenario: Historical session

- **WHEN** the library knows a session with no `pid`
- **THEN** it is not published

#### Scenario: Provider error

- **WHEN** the library emits a provider error
- **THEN** a typed diagnostic is recorded and other sessions continue to be published

#### Scenario: Antigravity session waits on background work

- **WHEN** the library reports an Antigravity session `waiting` with `waitingFor` `task` or `subagent`
- **THEN** the extension publishes it as `running` with no `waitingFor`

#### Scenario: Antigravity session asks for approval

- **WHEN** the library reports an Antigravity session `waiting` with `waitingFor` `approval`
- **THEN** the extension publishes it as `waiting` with `waitingFor` `approval`

#### Scenario: Sub-millisecond turn end time

- **WHEN** the library reports a live Antigravity session whose last turn ended at `1795772970190.7083`
- **THEN** the extension publishes its last-turn end time as `1795772970190`
- **AND** the host accepts the publication

#### Scenario: Sub-millisecond end time in the catch-up reset

- **WHEN** the catch-up reset holds a Claude Code session and an Antigravity session whose last turn ended at a fractional millisecond
- **THEN** the host accepts the reset and both sessions are published

#### Scenario: Unusable turn end time

- **WHEN** the library reports a last-turn end time that is `NaN`, infinite, negative, or larger than the largest safe integer
- **THEN** the extension publishes the session without a last-turn end time

#### Scenario: Session closes during catch-up
- **WHEN** a session opens and closes before its harness's `ready`
- **THEN** it is not published
