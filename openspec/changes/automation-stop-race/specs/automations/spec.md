## ADDED Requirements

### Requirement: Stop prevents pending automation input and launches

After Stop succeeds for a run, a Write text action SHALL begin no more terminal
writes, including its separate Enter, and a Run command or Prompt agent action
SHALL begin no new terminal process. A Macro action still being looked up SHALL
never start. A run canceled during one of these actions SHALL finish as stopped.
This applies to Stop from a workspace client or MCP.

#### Scenario: Stop between typing and pressing Enter

- **WHEN** Stop succeeds while a Write text action is waiting for its text write
  to finish and it has yet to press Enter
- **THEN** the terminal keeps any text already delivered, receives no Enter from
  the run, and the run finishes as stopped

#### Scenario: Stop while input is queued

- **WHEN** Stop succeeds while the run's Write text input is queued behind
  another terminal write
- **THEN** the queued automation input is removed, the other writers keep their
  order, and the run finishes as stopped

#### Scenario: Stop while resolving a run terminal

- **WHEN** Stop succeeds while a Run command or Prompt agent action is resolving
  its home directory or terminal launch
- **THEN** no process or terminal panel starts for the run and the run finishes
  as stopped

#### Scenario: Stop after terminal creation is issued

- **WHEN** Stop is requested after terminal creation reaches the PTY backend
  but before it returns a session
- **THEN** Stop waits for creation to settle and requests termination if a
  terminal was created before reporting success. A live process retains its
  panel, and its exit finishes the run as stopped.

#### Scenario: Stop while looking up a Macro

- **WHEN** Stop succeeds while a run is looking up its Macro
- **THEN** the Macro never starts and the run finishes as stopped

#### Scenario: Stop while the final input is in flight

- **WHEN** Stop succeeds while a Write text action is waiting for its last
  terminal write to finish
- **THEN** any bytes already delivered stay in the terminal and the run
  finishes as stopped
