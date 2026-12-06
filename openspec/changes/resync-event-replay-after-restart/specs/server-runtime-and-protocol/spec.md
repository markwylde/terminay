## ADDED Requirements

### Requirement: Ordered event replay and resync

The ordered event journal SHALL replay only the events after a client's
starting revision when that revision is within its retained window, and SHALL
answer with a resync when the revision has fallen out of the window or is ahead
of the journal's current revision. A resync for an ahead revision SHALL report
the journal's current revision and cursor, and the subscription SHALL keep
delivering later live events.

#### Scenario: Replay within the retained window

- **WHEN** a client subscribes from a revision within the journal's retained window
- **THEN** the server replays only the events after that revision and reports no resync

#### Scenario: A caught-up client

- **WHEN** a client subscribes from a revision equal to the journal's current revision
- **THEN** the server replays no events and reports no resync

#### Scenario: A revision behind the retained window

- **WHEN** a client subscribes from a revision older than the journal's retained window
- **THEN** the server reports a resync so the client refreshes from feature snapshots

#### Scenario: A revision ahead of the journal

- **WHEN** a client subscribes from a revision higher than the journal's current revision
- **THEN** the server reports a resync at the journal's current revision instead of an empty event list

#### Scenario: A snapshot provider is present

- **WHEN** the journal has a feature snapshot provider and a client's revision is ahead of the journal's current revision
- **THEN** the resync carries the snapshot's revision and cursor, even though they are below the client's stale revision

#### Scenario: Live events after an ahead resync

- **WHEN** the journal appends an event after resynchronizing a client whose revision was ahead
- **THEN** the client receives that event on the same subscription
