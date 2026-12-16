## Why

Opening any GitHub issue or pull request in Terminay's forge detail pane always
fails with "GitHub did not answer with that item", so nobody can read a GitHub
item's body or comments inside Terminay (issue #733). The cause is the detail
GraphQL document: it selects `comments { totalCount }` (shared with search) and
`comments(last: 10)` in the same fragment. GraphQL forbids one response name
with two different argument sets, so GitHub rejects the whole document and
answers `errors` with `data: null`.

## What Changes

- The GitHub forge source's detail request asks for the recent comments under
  their own response name (`recentComments: comments(last: 10)`), so the
  document is valid and GitHub answers it.
- The item's comment count still comes from `comments { totalCount }`; the
  detail's comments come from `recentComments`.
- "GitHub forge queries" states where detail comes from, as "Gitea forge
  queries" already does, with pull request and issue detail scenarios that
  carry both the comment count and the recent comments.
- A unit test's fake GitHub endpoint rejects documents with conflicting field
  selections, as GitHub does, so every query the source sends is checked.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `built-in-extensions`: "GitHub forge queries" also states that detail comes
  from one GraphQL request GitHub accepts, carrying the comment count and the
  most recent comments.

## Impact

- `extensions/github/src/forge.ts` (`DETAIL_QUERY` and the detail mapping).
- `extensions/github/test/forge.test.mjs` (field-conflict check in the fake
  GitHub endpoint; detail tests).
- No protocol, host, UI, or permission change. Search queries are unaffected.
