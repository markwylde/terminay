## Why

Gitea pull requests and issues appear in creation order (#1468). An old item
with new activity sits on a later page: with 30 open pull requests and a page
of 20, the oldest one, updated today, is the first item of page 2.

`/repos/issues/search` sorts by creation date and has no sort parameter. The
Gitea extension assumes it sorts by last update.

## What Changes

- The Gitea source reads the matching items ahead, orders them by update time
  itself, and pages over that order. Where more than 500 items match, it reads
  the most recently updated ones first with `since` and `before`.
- The cursor records how far the pages have got by update time, instead of a
  page number and offset per request.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `built-in-extensions`: "Gitea forge queries" requires update order across
  pages, whatever order Gitea answers in, and no longer says how the cursor
  records positions.

## Impact

`extensions/gitea/src/forge.ts`, its export in `index.ts`, its tests and README. A query may make up to about ten
search requests per involvement filter instead of one. No protocol, host or UI
change.
