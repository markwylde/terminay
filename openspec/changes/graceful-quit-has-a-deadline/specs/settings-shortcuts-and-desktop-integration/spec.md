## ADDED Requirements

### Requirement: Graceful shutdown on quit has a deadline

Once Terminay's quit is accepted and graceful shutdown begins, Desktop SHALL hold the quit for graceful shutdown for at most 15 seconds. If shutdown has not finished by then, Desktop SHALL log that it overran and SHALL stop holding the quit without waiting for the pending steps. When every step finishes in time, Desktop SHALL perform its final quit at once.

#### Scenario: A shutdown step never finishes
- **WHEN** graceful shutdown begins and a step, such as stopping the MCP endpoint or a session holder call, never finishes
- **THEN** Desktop stops holding the quit 15 seconds after graceful shutdown began
- **AND** Desktop logs that graceful shutdown did not finish within the deadline

#### Scenario: Shutdown finishes in time
- **WHEN** every shutdown step finishes before the deadline
- **THEN** Desktop performs its final quit as soon as shutdown finishes, without waiting for the deadline, and no deadline remains pending

### Requirement: Saved MCP capabilities are forgotten at the shutdown deadline

When the person quits choosing to end terminals and graceful shutdown reaches its deadline, Desktop SHALL stop saving MCP capabilities and SHALL forget those saved for terminals before it stops holding the quit, even if ending the terminals has not finished. Shells the session holder has not yet ended by the deadline MAY keep running; they SHALL NOT regain MCP capabilities on the next start.

#### Scenario: Ending terminals never finishes
- **WHEN** the person quits choosing to end terminals and ending the terminal sessions never finishes
- **THEN** Desktop forgets the MCP capabilities saved for terminals before it stops holding the quit at the deadline
- **AND** a terminal still running when Terminay next starts has no MCP capability restored

#### Scenario: Terminals are kept and a step never finishes
- **WHEN** the person quits keeping terminals running and a shutdown step never finishes
- **THEN** Desktop keeps the saved MCP capabilities when it stops holding the quit at the deadline

### Requirement: Repeated quits during graceful shutdown

While Desktop waits for graceful shutdown within its deadline, a repeated quit SHALL NOT start a second shutdown. Once Desktop has stopped holding the quit, a later quit SHALL NOT be cancelled. Desktop SHALL perform its final quit once per graceful shutdown, even when a step that overran finishes later, and a step that fails after the deadline SHALL still be logged while Desktop is running.

#### Scenario: Quitting again within the deadline
- **WHEN** graceful shutdown is in progress, the deadline has not passed, and the person quits again
- **THEN** Desktop keeps waiting for the one shutdown already running and does not start another

#### Scenario: Quitting again after the deadline
- **WHEN** the deadline has passed while a shutdown step is still pending and the person quits again
- **THEN** that quit is not cancelled

#### Scenario: A late step finishes after the deadline
- **WHEN** a shutdown step that overran the deadline finishes, or fails, after Desktop has stopped holding the quit
- **THEN** Desktop does not perform its final quit a second time
- **AND** a failure is still logged if Desktop has not yet exited
