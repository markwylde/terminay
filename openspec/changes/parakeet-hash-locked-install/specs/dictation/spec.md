## ADDED Requirements

### Requirement: Parakeet hash-locked engine installation

Setup SHALL install the Parakeet engine and its entire transitive dependency closure only from a hash-locked requirements file shipped with Terminay Server, in which every package is pinned to an exact version with SHA-256 artifact hashes. Setup SHALL enforce hash checking, install prebuilt wheels only, and ignore ambient package-manager configuration.

#### Scenario: Engine installation is hash-locked

- **WHEN** Parakeet setup installs the engine
- **THEN** it installs from the shipped requirements file with hash checking required, wheels only, and ambient configuration ignored
- **AND** every package in that file, including every transitive dependency, is pinned to an exact version with SHA-256 hashes

#### Scenario: A dependency does not match the lock

- **WHEN** a package served during setup is missing from the lock, has no matching wheel, or its artifact hash does not match
- **THEN** setup fails with an error and the engine is not reported as installed, including after the server restarts

### Requirement: Parakeet installation is bound to the shipped lock

The runtime SHALL report the Parakeet engine as installed only when its environment was completely installed from the lock the server currently ships.

#### Scenario: Environment installed from a different lock

- **WHEN** the private Python environment was installed from a lock other than the one the server ships
- **THEN** runtime status reports the engine as not installed and transcription does not start the worker

#### Scenario: Setup after a lock change

- **WHEN** the user runs setup after runtime status reported the engine as not installed because of a different lock
- **THEN** setup replaces the environment from the shipped lock and reports the engine as ready
