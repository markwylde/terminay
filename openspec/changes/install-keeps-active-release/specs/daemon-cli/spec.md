## ADDED Requirements

### Requirement: Installing a version already present never deletes it in place

When `versions/<version-or-revision>/` already exists, installing a verified archive SHALL keep that directory untouched if it is a real directory whose manifest is byte-for-byte the archive's and whose files still match it. Otherwise the CLI SHALL move the existing entry out of `versions/<version-or-revision>/` before moving the verified copy in, and SHALL delete the displaced copy only afterwards. Installing SHALL never recursively delete the directory at `versions/<version-or-revision>/`.

#### Scenario: Same version reinstalled over the running server

- **WHEN** an archive is installed whose version directory already exists, is the one `current` names, and matches the archive's manifest
- **THEN** that directory and every file in it are the same files as before, never removed and recreated
- **AND** `current` still names it and no other entry appears under `versions/`

#### Scenario: An inactive version is kept the same way

- **WHEN** an archive is installed whose version directory already exists and matches, but `current` names a different version
- **THEN** that directory is kept as it was and `current` is unchanged

#### Scenario: Damaged copy is replaced

- **WHEN** an archive is installed whose version directory already exists but a file in it no longer matches its manifest
- **THEN** the verified copy takes that directory's place and validates against its manifest
- **AND** the displaced copy is removed and no other entry remains under `versions/`

#### Scenario: Intact copy of a different build is replaced

- **WHEN** an archive is installed whose version directory already exists and is intact, but its manifest differs from the archive's
- **THEN** the archive's verified copy takes that directory's place

#### Scenario: Extra, linked or unsafe entries are not intact

- **WHEN** an archive is installed whose version directory already exists with the same manifest, but it holds an entry the archive does not, a symbolic link, a file that lost read or execute bits a fresh unpack has, or a group- or world-writable or setuid entry
- **THEN** the archive's verified copy takes that directory's place

#### Scenario: Swap fails part way

- **WHEN** the existing copy has been moved aside and the verified copy cannot be moved into its place
- **THEN** the displaced copy is moved back to `versions/<version-or-revision>/` and the install fails
