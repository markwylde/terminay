## MODIFIED Requirements

### Requirement: Transactional installation pipeline

Installation SHALL:

- resolve the exact package, version, and integrity, and fetch metadata for preview
- require an authorized confirmation bound to that preview digest
- create an isolated staging slot and exact lockfile
- reject non-npmjs, git, file, link, or remote dependencies, and missing integrity
- materialize production and optional dependencies with lifecycle scripts disabled, development dependencies omitted, and binary links disabled
- reject trees containing `binding.gyp` or required install lifecycle scripts, while accepting prebuilt native `.node` modules
- validate file, count, size, symlink, entrypoint, manifest, API, and engine limits, and record package-lock and inventory hashes
- atomically promote an immutable content-addressed version slot
- probe it in a fresh extension host, separate from any host running the
  extension, without stopping or unpublishing the running version
- change the active pointer only after successful definition and registration

#### Scenario: Exact package installs cleanly

- **WHEN** a custom exact npm package is installed
- **THEN** it materializes with lifecycle scripts disabled and cannot use a git, file, http, or alias specification or a tree requiring a native build or install script

#### Scenario: Prebuilt native dependency

- **WHEN** a package's production or optional dependency ships a prebuilt `.node` module
- **THEN** it materializes and the extension may load it

#### Scenario: Active pointer moves last

- **WHEN** the probe in a fresh extension host succeeds and definition and
  registration complete
- **THEN** the active pointer changes to the new content-addressed slot

#### Scenario: Broken update while the old version runs

- **WHEN** a running extension is updated to a version whose activation fails in
  the probe
- **THEN** the update fails with the reason, and the old version stays active,
  running and published, with no restart scheduled for it

#### Scenario: Replacing a quarantined version

- **WHEN** a quarantined extension is updated or rolled back to a different
  version that passes its probe
- **THEN** the replaced version's quarantine and crash history are cleared and
  the selected version runs
