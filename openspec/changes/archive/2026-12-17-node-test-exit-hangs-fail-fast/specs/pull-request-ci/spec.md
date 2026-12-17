## ADDED Requirements

### Requirement: A server-core test file that hangs while exiting fails fast

On Linux, `@terminay/server-core`'s `test` and `test:ci` scripts SHALL watch each test-file process from outside once it begins to exit, learning of its end from the process itself and using a one-shot 30-second deadline, never a periodic check. A process still running at the deadline SHALL be killed so its file fails, after the log names it and lists each thread's state and wait channel, with a native stack when a debugger can attach in bounded time.

#### Scenario: A file deadlocks in process exit

- **WHEN** a server-core test file's tests all pass and its process then never finishes exiting
- **THEN** about 30 seconds later the log lists that process's threads with their states and wait channels, the process is killed, and the test run fails naming that file, well before the job timeout

#### Scenario: No debugger can attach

- **WHEN** a test-file process hangs while exiting on a runner without `gdb`, or where tracing is refused
- **THEN** the thread states are still logged and the process is still killed at the deadline

#### Scenario: A file exits normally

- **WHEN** a server-core test file's process exits promptly, whether its tests passed or failed
- **THEN** the watchdog prints nothing and the file's result is unchanged

#### Scenario: A test forks a Node child

- **WHEN** a server-core test forks a Node child process, from any working directory
- **THEN** the child starts without loading the watchdog
