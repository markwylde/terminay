## Context

`extensions/github/src/forge.ts` builds two GraphQL documents from a shared
`ITEM_FIELDS` fragment string. `ITEM_FIELDS` selects `comments { totalCount }`
for the summary's comment count. `DETAIL_QUERY` appends
`comments(last: 10) { nodes { … } }` to the same inline fragment. GraphQL's
"overlapping fields can be merged" rule rejects one response name selected with
different arguments, so GitHub answers every detail request with `errors` and
`data: null`, and `detail()` throws "GitHub did not answer with that item".

The existing detail test passed because its fake endpoint returned canned data
for any document.

## Goals / Non-Goals

**Goals:**
- GitHub accepts the detail document and the detail pane loads.
- The summary's comment count and the detail's recent comments both survive.
- Tests catch a document GitHub would reject.

**Non-Goals:**
- Changing the provider-neutral model, the host service, or the UI.
- Adding a GraphQL library or schema to the extension.

## Decisions

- **Alias the recent comments** as `recentComments: comments(last: 10)`, as the
  issue decided. Alternatives: drop `comments { totalCount }` from detail
  (needs a separate fragment for detail and loses the total); request
  `comments(last: 10) { totalCount nodes }` only in detail (works, but forks the
  shared fragment and keeps the same latent collision for the next field). The
  alias is the smallest change and keeps `ITEM_FIELDS` shared.
- **Detail reads `recentComments.nodes`**; `toSummary` keeps reading
  `comments.totalCount`.
- **Test-side conflict check**: the fake GitHub endpoint in
  `forge.test.mjs` tokenises each document and rejects one where a response name
  is selected with different field names or arguments in one selection set,
  answering `{ data: null, errors }` as GitHub does. Inline fragment fields are
  checked together with their parent selection set, which is stricter than
  GraphQL but catches a field added beside a fragment. It applies to every test,
  so search documents are checked too. A full GraphQL validator would need
  GitHub's schema and a new dependency; this check covers the rule that broke.

No security or architectural boundary is crossed: the change stays inside the
extension's request to its own forge, with the same credential, origin, and
bounds.

- **The checker is bounded**: every loop stops at the end of the token list
  and throws on an unbalanced document, so a malformed query fails the test
  instead of hanging it (a synchronous loop is beyond `--test-timeout`).

## Risks / Trade-offs

- [The test checker is not a full GraphQL validator] → It covers the
  overlapping-fields rule for the documents this extension writes today
  (`SEARCH_QUERY`, `DETAIL_QUERY`, `VIEWER_QUERY`). Known blind spots: the same
  arguments in a different order are reported as a conflict, as are differing
  fields in fragments on different types (which GraphQL allows); the
  sub-selections of same-named fields are not compared; named fragment spreads
  throw, and directives and `#` comments are not parsed.
  The extension uses none of these; anything else GitHub rejects still surfaces
  as the same detail error in use.
