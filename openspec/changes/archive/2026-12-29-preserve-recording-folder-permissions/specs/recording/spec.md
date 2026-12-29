## ADDED Requirements

### Requirement: Recording folder access

Terminay Server SHALL preserve the permissions of existing directories when registering recording roots or writing recordings. Where filesystem permissions are supported, it SHALL create missing recording directories and new cast and metadata files with user-only access. Before opening a new cast it SHALL check that the date directory resolves inside the canonical recording root.

#### Scenario: Opening an existing root
- **WHEN** the server starts with, lists, imports, or starts a recording in an existing recording root
- **THEN** the directory retains its permissions, including when the configured root resolves through a symlink

#### Scenario: Writing in an existing date directory
- **WHEN** the server creates a cast or writes its metadata in an existing date directory
- **THEN** that directory retains its permissions

#### Scenario: Missing recording directory
- **WHEN** the server starts a recording that requires new directories beneath an existing shared folder
- **THEN** each new directory and each new recording file has user-only access where supported, and the existing folder retains its permissions

#### Scenario: Date directory resolves outside the root
- **WHEN** the date directory for a new recording resolves outside the canonical recording root
- **THEN** the recording fails before the cast is opened
