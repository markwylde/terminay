## MODIFIED Requirements

### Requirement: Server-generated diff contract

The server SHALL determine repository membership, obtain the working tree versus `HEAD` diff for the requested file, normalize hunks into bounded structured rows, and report missing Git, non-repository, binary, too-large, and no-diff states. The server SHALL interpret the selected file path literally when obtaining that diff. Clients SHALL NOT receive raw Git command output as the rendering contract.

#### Scenario: File in a repository

- **WHEN** a tracked file is opened in Diff mode
- **THEN** the server returns the working tree versus `HEAD` diff normalized into bounded structured rows

#### Scenario: Diff unavailable states

- **WHEN** Git is missing, the file is outside a repository, the content is binary, the diff is too large, or there is no diff
- **THEN** the server reports that distinct state

#### Scenario: Too-large Git diff

- **WHEN** a bounded Git diff exceeds its limit
- **THEN** the server reports its explicit too-large state rather than disabling Diff mode

#### Scenario: An unchanged bracketed file has edited neighbors

- **WHEN** `[id].ts` matches `HEAD` and `i.ts` and `d.ts` have edits
- **THEN** the server reports no changes and returns no hunks for `[id].ts`

#### Scenario: A bracketed file and its neighbors are edited

- **WHEN** `[id].ts`, `i.ts` and `d.ts` all have edits
- **THEN** the server returns only the hunks for `[id].ts`
