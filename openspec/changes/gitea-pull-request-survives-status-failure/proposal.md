## Why

A Gitea pull request disappears from the list, with no message, when only its CI
status request fails; opening it says Gitea did not answer with the pull
request (#1472). The branches and the combined status are read in one `try`, so
a failed status read discards the branches already read, and a pull request
without branches is not listed.

## What Changes

- A failed combined status read leaves the pull request listed and openable,
  with its branches and no checks summary.
- A status request gives up after 5 seconds, and all of one call's after 10, so
  unanswered ones do not run out the 15-second forge call that the whole list
  shares.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `built-in-extensions`: Gitea forge queries states what happens when a pull
  request's combined status cannot be read.

## Impact

`extensions/gitea/src/forge.ts` and its tests. No API or dependency changes.
