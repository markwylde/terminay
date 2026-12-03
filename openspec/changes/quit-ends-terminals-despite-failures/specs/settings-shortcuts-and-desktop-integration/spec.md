## ADDED Requirements

### Requirement: Quitting and ending terminals completes every step when one fails

When the person quits Terminay choosing to end terminals, Desktop SHALL end every terminal session, including shells the session holder keeps, then forget the MCP capabilities saved for terminals, then stop the MCP endpoint, remote access and the local server. Each step SHALL be attempted even if an earlier one failed, and every stop SHALL finish before Desktop closes its diagnostics. A failed step SHALL be recorded as a failed local server stop and SHALL NOT keep Terminay from quitting.

#### Scenario: The terminal service fails to end its sessions
- **WHEN** the person quits choosing to end terminals and the server's terminal service fails to end its sessions
- **THEN** the session holder still ends every shell it keeps
- **AND** Desktop forgets the saved MCP capabilities, stops the MCP endpoint and remote access, and shuts down the local server
- **AND** the desktop diagnostics record the local server stop as failed, not as a clean stop
- **AND** Terminay quits

#### Scenario: Forgetting saved MCP capabilities fails
- **WHEN** the person quits choosing to end terminals and the saved MCP capabilities cannot be removed
- **THEN** Desktop still stops the MCP endpoint and remote access and shuts down the local server
- **AND** the desktop diagnostics record the local server stop as failed

#### Scenario: One stop fails
- **WHEN** stopping the MCP endpoint, remote access, or the local server fails during quit
- **THEN** the other stops still run to completion before Desktop closes its diagnostics
- **AND** the desktop diagnostics record the local server stop as failed

#### Scenario: Every step succeeds
- **WHEN** the person quits choosing to end terminals and every step succeeds
- **THEN** Desktop ends the terminal sessions before it forgets the saved MCP capabilities and shuts down the local server
- **AND** the desktop diagnostics record a clean local server stop

#### Scenario: Terminals are kept
- **WHEN** the person quits keeping terminals running
- **THEN** Desktop neither ends terminal sessions nor forgets the saved MCP capabilities, and still stops the MCP endpoint, remote access and the local server
