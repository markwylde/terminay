## ADDED Requirements

### Requirement: A superseded or failed watch attempt leaves no watch running

The Explorer SHALL stop the watch that an effect run started when that run is
superseded before the watch's subscription returns, and SHALL release that
subscription, so each expanded folder has exactly one watch. When subscribing to
a watch that was started fails, the Explorer SHALL stop that watch. No watch
started by a superseded run, and no watch left by a failed subscription, SHALL
remain running.

#### Scenario: Another folder is expanded while a watch is starting

- **WHEN** a folder's watch is still being subscribed and the set of expanded
  folders then changes
- **THEN** the watch the superseded run started is stopped and its subscription
  released
- **AND** each expanded folder has exactly one watch

#### Scenario: A folder is collapsed while its watch is starting

- **WHEN** a folder is expanded and then collapsed before its watch subscription
  returns
- **THEN** the watch started for it is stopped and its subscription released
- **AND** no watch remains for that folder

#### Scenario: A subscription fails

- **WHEN** subscribing to a watch that was started for a folder fails
- **THEN** that watch is stopped
- **AND** no watch remains for that folder
