## ADDED Requirements

### Requirement: Every settings migration keeps its own backup

Before replacing stored server settings with a migrated version, the server
SHALL durably write the exact stored source to an owner-only backup beside the
settings file, named by the source's schema version and revision. A backup MUST
NOT be overwritten, and an existing one SHALL stand for a migration only when it
holds exactly that migration's source. Standalone servers and Desktop SHALL write
backups the same way.

#### Scenario: A later migration on an install that was migrated before

- **WHEN** the settings were migrated once, leaving a backup, and a later build
  migrates them again from a newer schema
- **THEN** the earlier backup is unchanged and a second backup holds the exact
  source of the later migration

#### Scenario: A migration is retried after it was interrupted

- **WHEN** the backup of a migration was written but its commit did not finish,
  and the migration runs again
- **THEN** the existing backup is kept as that migration's backup and no
  duplicate is written

#### Scenario: A different source with the same schema and revision

- **WHEN** a backup already exists for a schema version and revision, and a
  migration runs from a different source that carries the same schema version
  and revision
- **THEN** the existing backup is unchanged and the new source is written to its
  own backup file

#### Scenario: A source without a schema version or revision

- **WHEN** the stored source has no valid schema version or revision
- **THEN** its backup is named as having none, and a later source that does carry
  them gets a different backup

#### Scenario: The backup cannot be written or checked

- **WHEN** writing the backup fails, or an existing backup cannot be read
- **THEN** the migration fails and the stored settings are not replaced

#### Scenario: Backups are readable only by their owner

- **WHEN** a backup is written on macOS or Linux
- **THEN** its file mode is 0600

#### Scenario: The host does not change the backup

- **WHEN** the same stored source is migrated by a standalone server and by
  Desktop
- **THEN** each writes the same backup file name and content beside its own
  settings file
