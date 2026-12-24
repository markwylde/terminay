## ADDED Requirements

### Requirement: A held terminal's process is ended on Windows

On Windows a session holder SHALL end a terminal's process by closing its console, without a signal, and SHALL close each console no more than once. A terminal that has printed nothing yet SHALL have its console closed when its first output arrives. This SHALL apply to closing the terminal, to a signal sent to it, and to closing the holder. Ending a terminal that has printed nothing yet SHALL NOT raise an error that nothing catches.

#### Scenario: A kept terminal running a job is closed

- **WHEN** a user closes a held terminal on Windows while another terminal is open
- **THEN** its shell ends
- **AND** its console is closed once
- **AND** the other terminal keeps running

#### Scenario: A terminal is closed before its first output

- **WHEN** a held terminal on Windows is closed before it prints and its first output then arrives
- **THEN** its shell ends
- **AND** the holder and its other terminals keep running

#### Scenario: A signal is sent to a held terminal

- **WHEN** a signal is sent to a held terminal on Windows
- **THEN** its console is closed and its shell ends
- **AND** closing the terminal afterwards does not close the console again

#### Scenario: The holder closes

- **WHEN** a session holder on Windows closes with live terminals
- **THEN** each terminal's shell ends
- **AND** each console is closed once
