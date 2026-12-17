## ADDED Requirements

### Requirement: An agent can put the desktop in front of the user

An MCP agent SHALL be able to open a desktop tab on the client it is talking from, through the MCP workspace view's `open_desktop`, and SHALL learn the desktop's state in the result. Beyond the server desktop tools the MCP desktop control capability defines, this SHALL be the only desktop fact an MCP principal receives. An MCP principal SHALL still be refused every desktop operation of this capability, and the tab SHALL open its stream on its own client's connection under this capability's authority, as a tab the user opens does.

#### Scenario: Agent opens the desktop

- **WHEN** an agent calls `open_desktop` and the desktop is ready
- **THEN** a desktop tab opens on the agent's client, the stream belongs to that client's connection, and the agent receives the state `ready` and no picture

#### Scenario: Agent asks for a desktop operation

- **WHEN** an MCP principal asks for desktop status or a desktop stream directly
- **THEN** it is refused as forbidden
