## MODIFIED Requirements

### Requirement: OSC 7501 program status capability reply

When a program in a terminal sends the OSC 7501 capability query, `ESC ] 7501 ; ? ST` or the same query terminated by `BEL`, the server SHALL answer on that terminal's PTY with `ESC ] 7501 ; ? : states=idle,working,done,blocked,error : kinds=permission,question,auth ST`, without the spaces. Only a payload that is exactly `?` SHALL be treated as the query. The server SHALL answer from the server, whether or not any client is attached, and SHALL answer each query once. The reply SHALL NOT count as user input: it SHALL NOT acknowledge, clear attention, settle the session, or open the window in which output is treated as the echo of typing. The server SHALL answer in every session, including one whose activity is provider-authoritative.

Without a bound agent, a live root report naming the foreground program with `app` SHALL supply fallback idle or working in preference to foreground presence, shell execution and redraws. Active progress takes precedence. A report may precede foreground discovery. A clear, command boundary, foreground departure or provider binding SHALL end this override. Child, unrelated and retained records SHALL NOT establish it. Reports SHALL NOT create agent entries or override provider state.

#### Scenario: Query answered

- **WHEN** a program writes `ESC ] 7501 ; ? ST` to its terminal
- **THEN** the program reads `ESC ] 7501 ; ?:states=idle,working,done,blocked,error:kinds=permission,question,auth ST` on its input

#### Scenario: No client attached

- **WHEN** a program sends the query while no client is attached to the terminal
- **THEN** the server still answers it

#### Scenario: Reply is not user input

- **WHEN** the server answers the query in a session that has unread finished activity
- **THEN** the session stays unread and its attention is unchanged

#### Scenario: Echoed reply is not a query

- **WHEN** a terminal's output contains `ESC ] 7501 ; ?:states=idle ST`
- **THEN** the server does not answer it

#### Scenario: Idle before the first prompt

- **WHEN** a foreground program announces idle before it creates a session and redraws its prompt
- **THEN** the terminal stays idle until the program reports working

#### Scenario: A bound session takes over

- **WHEN** a program reports idle while its bound journal says running
- **THEN** the terminal stays working

#### Scenario: Reports leave activity alone

- **WHEN** a report names a different program from the foreground executable
- **THEN** the terminal uses its other fallback evidence
