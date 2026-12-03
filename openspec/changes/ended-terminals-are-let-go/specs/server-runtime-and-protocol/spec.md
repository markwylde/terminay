## ADDED Requirements

### Requirement: Ended terminals do not count toward the session limit

Only running terminals SHALL count toward the server's terminal session limit. An ended terminal SHALL NOT stop a new terminal from opening.

#### Scenario: Opening a terminal after many have ended
- **WHEN** more terminals than the session limit have opened and ended on a running server
- **THEN** a new terminal opens

#### Scenario: The limit counts running terminals
- **WHEN** the session limit is reached and one of the running terminals ends
- **THEN** a new terminal opens
- **AND** the ended terminal's panel still shows its output and exit

### Requirement: A terminal is let go when its panel closes

The server SHALL keep an ended terminal's retained output and exit while its panel is open, except under the ended-terminal bound. When a terminal's panel or project closes, the server SHALL let the terminal go: at once if it has ended, or once it ends if it is running and has no panel by then. Once a terminal is let go, the server and its Desktop host SHALL hold nothing more for it, and it SHALL no longer be readable, writable, or subscribable.

#### Scenario: Closing the panel of an ended terminal
- **WHEN** a terminal has ended and its panel is closed
- **THEN** the server no longer holds the terminal, its retained output, or its activity state
- **AND** Desktop no longer holds recent output for it

#### Scenario: Closing the panel of a running terminal
- **WHEN** a terminal's panel is closed while it is running, and it then ends without a panel
- **THEN** the server lets the terminal go once its exit has been delivered

#### Scenario: A running terminal that gets a panel again
- **WHEN** a terminal's panel is closed while it is running, and it is given a panel again before it ends
- **THEN** the terminal is kept after it ends, with its output and exit

#### Scenario: Closing a project
- **WHEN** a project with ended terminals is closed
- **THEN** the server lets those terminals go

#### Scenario: Moving a panel to another project
- **WHEN** a terminal panel is moved to another project
- **THEN** the terminal is kept

### Requirement: Ended terminals are bounded

The server SHALL keep at most as many ended terminals as its session limit. When another terminal ends beyond that, the server SHALL let go of the terminal that ended longest ago.

#### Scenario: More ended terminals than the limit
- **WHEN** more terminals than the session limit have ended with their panels still open
- **THEN** the server keeps only as many ended terminals as the limit, letting go of those that ended first
