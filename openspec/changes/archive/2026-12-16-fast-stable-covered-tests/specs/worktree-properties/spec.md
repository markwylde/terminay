## ADDED Requirements

### Requirement: Worktree properties belong to the branch they were published for

A source's properties for a worktree SHALL describe the branch in the repository context they were published for. When a listing shows that worktree on a different branch, Terminay SHALL drop those properties in that same listing and announce the change, so no client shows a pull request or checks from the previous branch. A new commit on the same branch SHALL keep the properties until the source publishes again.

#### Scenario: A checkout to a branch without a pull request

- **WHEN** a worktree whose properties name a pull request is checked out to a new branch at the same commit
- **THEN** the first listing that shows the new branch carries no pull request for it

#### Scenario: A commit keeps the pull request

- **WHEN** a commit is made on the branch whose properties name a pull request
- **THEN** the pull request stays shown until the source publishes again
