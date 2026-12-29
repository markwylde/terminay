## MODIFIED Requirements

### Requirement: Server-owned worktree removal

Worktree removal SHALL be server-owned and identity-bound. The client SHALL submit only the project, repository, and opaque worktree IDs, optionally the full HEAD it reviewed. The server SHALL obtain the canonical path from a fresh bounded worktree listing, recheck status immediately before invoking Git, and then verify that the exact identity disappeared. Main and bare worktrees SHALL be rejected. In a bare repository, every checkout SHALL be listed as linked.

#### Scenario: Removal by identity

- **WHEN** a client requests removal with project, repository, and opaque worktree IDs
- **THEN** the server resolves the canonical path from a fresh bounded listing, rechecks status, invokes Git, and verifies the exact identity disappeared

#### Scenario: Prunable stale registration

- **WHEN** Git marks a linked worktree prunable
- **THEN** the listing reports it prunable
- **AND** confirmed removal removes only that worktree’s registration, without running status inside its path or changing anything at that path
- **AND** no worktree-list or status error is reported

#### Scenario: Locked worktree whose folder was removed

- **WHEN** a locked linked worktree's `.git` no longer exists, including when its folder or a parent folder has been removed
- **THEN** the listing reports it prunable
- **AND** confirmed removal removes its registration and keeps its branch

#### Scenario: Path no longer holds the worktree

- **WHEN** a linked worktree's `.git` file was removed, its folder emptied, or its path replaced by a file
- **THEN** confirmed removal removes its registration
- **AND** whatever remains at the path is left untouched

#### Scenario: Other stale registrations

- **WHEN** a prunable worktree is removed while another registration is also stale
- **THEN** the other registration remains listed

#### Scenario: Protected worktree kinds

- **WHEN** removal targets a main or bare worktree
- **THEN** the request is rejected

#### Scenario: Locked linked worktree

- **WHEN** the user confirms removal of a linked worktree that Git reports as locked
- **THEN** the server removes it
- **AND** the worktree identity is no longer listed

#### Scenario: Stale reviewed HEAD

- **WHEN** the reviewed HEAD no longer matches
- **THEN** the removal is reported as stale rather than performed

#### Scenario: Worktree listing for a bare repository

- **WHEN** a bare repository has linked checkouts
- **THEN** the listing marks the repository entry as bare and all checkouts as linked, including the checkout of the default branch

#### Scenario: Confirmed removal of the first linked checkout

- **WHEN** the user confirms removal of the first linked checkout of a bare repository
- **THEN** the server removes the checkout
- **AND** the bare repository and the other linked checkouts remain registered

#### Scenario: Missing locked first linked checkout

- **WHEN** the first linked checkout of a bare repository is locked and its working tree has disappeared
- **THEN** the listing reports it as prunable
- **AND** confirmed removal removes its registration

### Requirement: Server-owned clean-only worktree removal

The server SHALL offer a clean-only worktree removal that is identity-bound in the same way as forced removal and SHALL require the full HEAD the client reviewed. The server SHALL obtain the canonical path from a fresh bounded worktree listing and, immediately before invoking Git, SHALL recompute effective cleanliness: no working-tree entries, including untracked files, and no effective committed changes relative to the repository default branch. A worktree that is not clean SHALL be refused with a structured not-clean result and SHALL be left untouched. A changed HEAD SHALL be reported as stale. Main, bare, and prunable worktrees SHALL be rejected. The server SHALL invoke Git's unforced worktree removal, so Git's own refusal of a modified worktree remains in effect, and SHALL verify that the exact identity disappeared.

#### Scenario: Clean worktree removed

- **WHEN** a client requests clean-only removal of a linked worktree that is still clean at the reviewed HEAD
- **THEN** the server removes it without forcing and verifies the identity is no longer listed

#### Scenario: Worktree gained an untracked file after the listing

- **WHEN** a file is created in the worktree after the client's listing and before the server's recheck
- **THEN** the removal is refused as not clean
- **AND** the worktree folder and the new file still exist

#### Scenario: Worktree gained an unmerged commit after the listing

- **WHEN** the worktree's HEAD no longer matches the reviewed HEAD
- **THEN** the removal is reported as stale rather than performed

#### Scenario: Reviewed HEAD omitted

- **WHEN** a clean-only removal request carries no reviewed HEAD
- **THEN** the request is rejected

#### Scenario: Locked worktree

- **WHEN** clean-only removal targets a clean worktree that Git reports as locked
- **THEN** the server lifts the lock and removes it without forcing

#### Scenario: Read-only authorization

- **WHEN** a client without write scope requests clean-only removal
- **THEN** the request is rejected

#### Scenario: Clean-only removal of the first linked checkout

- **WHEN** a client requests clean-only removal of the first linked checkout of a bare repository and it is still clean at the reviewed HEAD
- **THEN** the server removes that checkout and verifies its identity is no longer listed

#### Scenario: Clean-only protection in a bare repository

- **WHEN** a clean-only request targets the bare entry or a prunable linked checkout
- **THEN** the server rejects the request and keeps the entry registered
