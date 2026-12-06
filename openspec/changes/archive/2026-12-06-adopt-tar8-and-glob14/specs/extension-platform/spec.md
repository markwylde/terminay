## ADDED Requirements

### Requirement: Installer extraction stays inside the package directory

The installer SHALL extract every package tarball, from the registry or a staged
upload, only inside that package's own directory. An entry whose path is absolute,
contains `..`, or passes through a symbolic link SHALL NOT be written outside it, and
no symbolic or hard link SHALL be created from an archive entry. This holds even for an uploaded archive
that already passed inspection.

#### Scenario: Hostile entries in an extracted tarball

- **WHEN** the installer materializes a package tarball containing a traversal path,
  an absolute path, a sibling-package path, a symbolic link pointing outside the
  package, or an entry written through such a link
- **THEN** none of those entries is written outside the package's directory, and no
  link is created

#### Scenario: Hard link entry

- **WHEN** a package tarball contains a hard link entry
- **THEN** the installer creates no link for it

#### Scenario: Well-formed package

- **WHEN** the installer materializes a well-formed package with a declared bin file
- **THEN** its files are extracted with their content, and on a POSIX host the bin
  file is executable by its owner

### Requirement: Installer verifies each tarball's integrity

The installer SHALL read every package tarball to its end and verify it against its
expected integrity. A tarball whose bytes do not match SHALL fail the installation.

#### Scenario: Integrity mismatch

- **WHEN** a package tarball's bytes do not match the integrity recorded for it
- **THEN** the materialization fails with an integrity error and the package is not
  installed
