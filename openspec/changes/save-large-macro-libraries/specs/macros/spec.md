## ADDED Requirements

### Requirement: Macro libraries can exceed the frame header size

Authorized clients SHALL be able to write valid macro definitions and replace a macro library above the frame header limit within the protocol body and frame limits. A successful mutation SHALL return the normalized library at the committed revision. A subscribed client SHALL refresh its library when a delivery gap requires resynchronization and SHALL retain the newest revision it has observed.

#### Scenario: An upsert grows the library beyond the header limit

- **WHEN** an authorized client adds a macro that grows the library past 64 KiB
- **THEN** the save succeeds with the committed state and another subscribed client observes that library

#### Scenario: Replacing a large categorized library

- **WHEN** an authorized client saves a full replacement whose JSON exceeds the frame header limit
- **THEN** the server commits the replacement as one revision and returns its normalized macros and ordered categories

#### Scenario: Ambiguous or malformed macro write

- **WHEN** a replace or upsert payload is duplicated across the header and body, or its body is malformed
- **THEN** the server returns a validation error without modifying the library

#### Scenario: Another macro change arrives during a refresh

- **WHEN** a macro change or another resync notice arrives while a stale snapshot query is in flight
- **THEN** the subscription retains the newest revision and processes the pending invalidation

#### Scenario: Negotiating the macro write format

- **WHEN** the server advertises `macros.body-writes`
- **THEN** replace and upsert can carry canonical UTF-8 JSON in the body with an empty header payload and retain the expected revision in the envelope

#### Scenario: Inline macro write

- **WHEN** a client saves to a server without `macros.body-writes`
- **THEN** it uses the inline write format

#### Scenario: A resync read fails or its subscription closes

- **WHEN** a refresh fails or its subscription closes before the read completes
- **THEN** the read publishes no state, and an active subscription can refresh on a subsequent change
