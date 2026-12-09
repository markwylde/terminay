## ADDED Requirements

### Requirement: Standalone-server tests leave nothing running

A test in `apps/terminay-server/test/` that starts a long-running standalone server SHALL end, however the test ends, that server, every process the server started, and the server desktop it started. It SHALL also remove the test's temporary root, so that nothing the test started outlives it. A test's server SHALL inherit no `TERMINAY_*` setting from a Terminay Server the tests run under. Its terminals SHALL NOT outlive it unless the test asks for that.

#### Scenario: A test times out and is force-exited

- **WHEN** a standalone-server test hangs past `--test-timeout` after its server and server desktop have started, and `--test-force-exit` ends its process
- **THEN** within 20 seconds no process started under that test's temporary root is still running, including the server, the desktop holder, the display server and the desktop session

#### Scenario: The test process exits without running its cleanup

- **WHEN** the process running a standalone-server test calls `process.exit()` while the test's server is running and before the test's own cleanup has run
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: The test runner is interrupted

- **WHEN** the test process running a standalone-server test receives `SIGINT`, `SIGTERM` or `SIGHUP` while the test's server and server desktop are running
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: The test process is killed outright

- **WHEN** the test process running a standalone-server test, or its whole process group, is sent `SIGKILL` while the test's server and server desktop are running
- **THEN** within 20 seconds no process started under that test's temporary root is still running

#### Scenario: A test ends normally

- **WHEN** a standalone-server test passes or fails
- **THEN** its server has exited and its temporary root has been removed before the test's after-hooks finish

#### Scenario: A server fails before readiness

- **WHEN** a test's server exits before printing readiness, or prints nothing within the readiness limit
- **THEN** the test fails naming the server's stderr, and the server and its root are still cleaned up after the test

#### Scenario: A server ignores SIGTERM

- **WHEN** a test's server, or a process in its process group, does not exit after SIGTERM within the stop grace period
- **THEN** its whole process group is killed

#### Scenario: A test restarts its server on the same root

- **WHEN** a test stops its server and starts another one on the same temporary root
- **THEN** the root and its data survive the stop, and the root is removed only after the test

#### Scenario: The root holds a directory without write permission

- **WHEN** a test made a directory under its root read-only and did not restore it before it ended
- **THEN** the root is still removed

#### Scenario: Tests run under a Terminay Server

- **WHEN** the server tests run in a terminal of a Terminay Server whose `TERMINAY_*` settings are in the environment
- **THEN** each test server starts with none of those settings, except any the test sets itself

#### Scenario: A test's terminals

- **WHEN** a standalone-server test that does not ask for its terminals to outlive the server ends
- **THEN** no shell it started is still running
