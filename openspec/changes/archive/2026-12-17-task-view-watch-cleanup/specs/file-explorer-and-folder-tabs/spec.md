## ADDED Requirements

### Requirement: A superseded or failed task-view watch attempt leaves no watch running

A Folder tab's Tasks view SHALL keep exactly one server-owned watch per task
directory, naming the project root as the empty resource. A watch whose attempt
is superseded or cleaned up before its subscription returns, and a watch whose
subscription fails, SHALL be stopped and its subscription released. A directory
whose watch cannot be established SHALL get at most one catch-up rescan and
SHALL NOT be rescanned on a timer.

#### Scenario: The watched task directories change while a watch is starting

- **WHEN** a task directory's watch is still being subscribed and a rescan then
  reports a set of task directories without it
- **THEN** the watch the superseded attempt started is stopped and its
  subscription released
- **AND** each task directory in the new set has exactly one watch

#### Scenario: A rescan keeps a directory whose watch is starting

- **WHEN** a task directory's watch is still being subscribed and a rescan then
  reports a set of task directories that still includes it
- **THEN** the watch the superseded attempt started is stopped
- **AND** that directory has exactly one watch

#### Scenario: The Tasks view is left while a watch is starting

- **WHEN** the Folder tab switches away from the Tasks view before a task
  directory's watch has started or its subscription has returned
- **THEN** that watch is stopped and its subscription released
- **AND** no task-view watch remains

#### Scenario: The Folder tab closes while a watch is starting

- **WHEN** the Folder tab is closed before a task directory's watch subscription
  returns
- **THEN** that watch is stopped and its subscription released
- **AND** no task-view watch remains

#### Scenario: A task-view watch subscription fails

- **WHEN** subscribing to a watch that was started for a task directory keeps
  failing
- **THEN** each watch started for it is stopped
- **AND** the Folder tab rescans its tasks once, not repeatedly

#### Scenario: The server reports a task-view watch unavailable

- **WHEN** the server reports a task directory's watch unavailable, again after
  every rescan
- **THEN** the Folder tab rescans its tasks once, not repeatedly

#### Scenario: A subscription fails after its attempt was superseded

- **WHEN** a task directory's watch subscription fails after a rescan
  superseded the attempt that started it
- **THEN** that watch is stopped
- **AND** the failure schedules no further rescan

#### Scenario: The Folder tab shows the project root

- **WHEN** the Folder tab's folder is the project root and shows Tasks
- **THEN** its root watch is started for the empty resource
