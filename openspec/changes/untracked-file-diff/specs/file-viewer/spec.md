## MODIFIED Requirements

### Requirement: Server-generated diff contract

The server SHALL determine repository membership, obtain the selected file's working tree versus `HEAD` diff, and normalize hunks into bounded structured rows. When the selected worktree has a `HEAD` commit, the server SHALL distinguish untracked files from tracked files with an empty diff. The server SHALL interpret the selected file path literally. A failed tracking lookup SHALL be reported as a query error. Clients SHALL NOT receive raw Git command output as the rendering contract.

#### Scenario: File in a repository

- **WHEN** a tracked file is opened in Diff mode
- **THEN** the server returns the working tree versus `HEAD` diff normalized into bounded structured rows

#### Scenario: Diff unavailable states

- **WHEN** Git is missing, the file is outside a repository, the file is untracked, the content is binary, the diff is too large, or a tracked file has no diff
- **THEN** the server reports that distinct state

#### Scenario: An untracked file and an unchanged tracked file

- **WHEN** the selected worktree has an untracked file and a tracked file that matches `HEAD`
- **THEN** the server reports no diff and no hunks for both files
- **AND** only the unchanged tracked file is reported as tracked

#### Scenario: Tracking differs between worktrees

- **WHEN** a file in a linked worktree has no diff and its tracking differs from the same relative path in the main worktree
- **THEN** the server reports the tracking state of the linked worktree's file

#### Scenario: An untracked bracketed file has tracked neighbors

- **WHEN** `[id].ts` is untracked and `i.ts` and `d.ts` are tracked
- **THEN** the server reports that `[id].ts` is untracked and returns no hunks

#### Scenario: The tracking lookup fails

- **WHEN** Git cannot complete the selected file's tracking lookup
- **THEN** the query fails with an error and has no tracking verdict

#### Scenario: A staged addition

- **WHEN** a newly added file is staged in the selected worktree
- **THEN** the server reports the file as tracked and returns its additions against `HEAD`

#### Scenario: Too-large Git diff

- **WHEN** a bounded Git diff exceeds its limit
- **THEN** the server reports its explicit too-large state rather than disabling Diff mode

#### Scenario: An unchanged bracketed file has edited neighbors

- **WHEN** `[id].ts` matches `HEAD` and `i.ts` and `d.ts` have edits
- **THEN** the server reports no changes and returns no hunks for `[id].ts`

#### Scenario: A bracketed file and its neighbors are edited

- **WHEN** `[id].ts`, `i.ts` and `d.ts` all have edits
- **THEN** the server returns only the hunks for `[id].ts`
