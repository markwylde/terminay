## ADDED Requirements

### Requirement: Diff refreshes keep their newest response

When refreshes of one panel's diff overlap, the Diff panel SHALL show the
result of the most recently started refresh, regardless of the order the
responses arrive in. A refresh that a newer refresh has superseded SHALL NOT
change the panel's diff, its status, or its repository information, and its
result SHALL NOT be shown to the person. This holds whether the superseded
refresh succeeds or fails. Starting a refresh supersedes every earlier refresh
in that panel, including one for another path.

#### Scenario: An older response arrives after a newer one

- **WHEN** two refreshes of one panel's diff overlap and the older refresh's response arrives after the newer refresh's response
- **THEN** the panel keeps the newer refresh's diff and does not show the older diff

#### Scenario: An older response arrives while the newer refresh is still in flight

- **WHEN** two refreshes of one panel's diff overlap and the older refresh's response arrives before the newer refresh has answered
- **THEN** the panel does not show the older diff; it shows the newer refresh's result once that refresh answers

#### Scenario: A superseded failure arrives after a newer success

- **WHEN** two refreshes of one panel's diff overlap, the newer refresh succeeds, and the older refresh then fails
- **THEN** the panel keeps the newer refresh's diff and does not show the older refresh's error

#### Scenario: A newer failure replaces an older success

- **WHEN** two refreshes of one panel's diff overlap, an older refresh succeeds, and the newer refresh then fails
- **THEN** the panel shows the newer refresh's failure

#### Scenario: A single refresh

- **WHEN** one refresh of a panel's diff runs with no other refresh in flight
- **THEN** the panel shows that refresh's diff and its status
