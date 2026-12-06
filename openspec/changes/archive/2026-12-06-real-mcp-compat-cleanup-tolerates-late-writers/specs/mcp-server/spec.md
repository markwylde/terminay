## ADDED Requirements

### Requirement: Provider compatibility results come from their assertions

The isolated provider compatibility test SHALL pass or fail on its
compatibility assertions alone. Before removing its scratch directory it SHALL
end the processes working or holding files inside that directory, and SHALL
retry the removal a bounded number of times. A cleanup that still cannot
finish SHALL produce a warning naming the directory and the error, and SHALL
NOT fail the test.

#### Scenario: A client's leftover child is still writing at cleanup

- **WHEN** every compatibility assertion has passed and a process started by a
  client keeps writing inside the scratch directory while cleanup runs, with
  its working directory inside the scratch directory
- **THEN** cleanup ends that process, removes the scratch directory, and the
  test passes

#### Scenario: The scratch directory cannot be removed

- **WHEN** every compatibility assertion has passed and the scratch directory
  still cannot be removed after the retries
- **THEN** the test prints a warning naming the directory and the error, and
  passes

#### Scenario: Process inspection is unavailable

- **WHEN** the host has no process table to inspect, or reading or signalling a
  process fails
- **THEN** cleanup skips that process and still attempts the removal without
  failing

#### Scenario: Unrelated processes are left alone

- **WHEN** cleanup runs while other processes work in a sibling directory that
  shares the scratch directory's path prefix
- **THEN** those processes are not signalled, and neither is the test's own
  process nor PID 1

#### Scenario: An assertion fails

- **WHEN** a compatibility assertion fails and cleanup then cannot remove the
  scratch directory
- **THEN** the test fails with that assertion's message
