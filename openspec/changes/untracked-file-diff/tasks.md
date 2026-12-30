## 1. Reproduction

- [x] 1.1 Run the real file query regression against unchanged code and record the untracked failure plus the passing tracked, staged and too-large controls.
- [x] 1.2 Run the Docker file viewer regression against unchanged code and record the missing disabled-tab reason.

## 2. File diff tracking

- [x] 2.1 Resolve tracking when a successful file diff command has empty output. Verify the adapter regression passes and cover an untracked bracketed filename with tracked neighbors, both directions of tracking divergence in a linked worktree, and a failed or truncated tracking lookup.
- [x] 2.2 Preserve existing Git outcomes for nonempty patches, unavailable Git and bounded diffs. Verify the standalone file Git test exercises the corrected tracking flag and the existing diff responses.

## 3. Viewer and delivery

- [x] 3.1 Verify the Diff tab reason and Text fallback in Docker and capture the visible state for the pull request.
- [x] 3.2 Run lint, type checks, relevant tests, OpenSpec validation and spec coverage. Record the before and after results in the pull request.
