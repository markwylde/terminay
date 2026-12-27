## ADDED Requirements

### Requirement: A signalling program is not working by presence

A foreground program that sends progress or a command marker SHALL NOT count as foreground-process evidence until the shell returns to the foreground. Other programs SHALL count, although the session stays claimed against the raw-output timer. Active progress sent before its program is observed SHALL belong to the first program observed while that progress is active; other signals sent then belong to none.

#### Scenario: Silent command after progress has ended

- **WHEN** progress is reported and cleared, the shell returns, and a program then runs silently
- **THEN** foreground-process evidence indicates working and raw output stays disregarded

#### Scenario: Another program takes the foreground

- **WHEN** a different program takes the foreground from a sender and runs silently
- **THEN** foreground-process evidence indicates working

#### Scenario: Sender stays in the foreground

- **WHEN** a foreground program reports progress, clears it and stays in the foreground, including after running a child
- **THEN** its presence does not indicate working

#### Scenario: Command marker sender

- **WHEN** a foreground program emits a command-finished marker and stays in the foreground
- **THEN** its presence does not indicate working

#### Scenario: Progress precedes discovery

- **WHEN** a program is first observed while its progress is active and then clears it
- **THEN** its presence does not indicate working
