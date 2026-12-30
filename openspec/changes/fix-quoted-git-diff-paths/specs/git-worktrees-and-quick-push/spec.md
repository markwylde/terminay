## MODIFIED Requirements

### Requirement: Identity-bound read-only Git queries

Read-only repository queries SHALL be bound to the canonical project, repository, and worktree identities held by the selected server. Status, branch, worktree, and diff responses SHALL be bounded and SHALL report detached heads, missing Git metadata, absent repositories or remotes, unmerged entries, and command failures as structured state. A client SHALL NOT substitute an arbitrary path or command working directory.

Structured diffs SHALL report decoded repository-relative file paths.

#### Scenario: Client supplies an arbitrary path

- **WHEN** a client submits an arbitrary path or command working directory in a Git query
- **THEN** the server uses its canonical identities instead and does not honour the supplied path

#### Scenario: Structured Git state

- **WHEN** a repository has a detached head, missing Git metadata, no repository or remote, or unmerged entries
- **THEN** the query response reports that as structured state

#### Scenario: Git quotes a modified filename

- **WHEN** Git quotes a modified file's path in the patch, such as for UTF-8 bytes or a literal double quote
- **THEN** the structured diff reports the same repository-relative filename as status

#### Scenario: Git quotes a rename path

- **WHEN** Git identifies a rename and quotes either path in the patch
- **THEN** the structured diff reports the decoded destination in `path` and the decoded source in `previousPath`, matching status
