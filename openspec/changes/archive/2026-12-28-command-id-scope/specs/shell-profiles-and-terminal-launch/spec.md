## MODIFIED Requirements

### Requirement: Profile identity and fields

Every profile SHALL have a stable opaque id, a unique display name, a launch
target, an ordered argument array, a startup mode, an environment overlay, and
optional terminal icon and colour metadata. Renaming or restyling a profile MUST
NOT change its identity. User-facing order SHALL be durable. The server SHALL assign a distinct opaque
ID for each accepted create. A retained retry on the same connection SHALL
return the original ID.

#### Scenario: Rename preserves identity

- **WHEN** a custom profile is renamed or its icon or colour changes
- **THEN** its opaque id is unchanged and existing references still resolve

#### Scenario: Duplicate display name

- **WHEN** a profile is saved with a display name already in use
- **THEN** validation reports the duplicate name inline and the record is not
  persisted

#### Scenario: A connection retries a profile create

- **WHEN** a connection retries its retained profile create with the same command ID and contents
- **THEN** the response returns the original profile ID and the catalogue contains one new profile
