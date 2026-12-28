## Context

The host merges accounts on the promise that a source's pages are ordered by
most recently updated. Gitea's search orders by creation date. It does accept
`since` and `before`, which filter on update time (both inclusive), and reports
the number of matches in `X-Total-Count`.

No security boundary is crossed: the same authenticated `GET` requests to the
same origin, with two more query parameters.

## Goals / Non-Goals

**Goals:** pages in update order, every item reachable, nothing repeated,
bounded requests in the ordinary case.

**Non-Goals:** host paging. The spec's per-repository listings and one request
per owner differ from the code today; that is left as it is.

## Decisions

- **Read a whole set, then sort.** When at most 500 items match, read all of
  them (pages of 50, at most six at a time) and sort by `updated_at`.
- **Window larger sets by update time.** Above 500, ask for items updated since
  a time before the upper bound: start one day back, widen or narrow until the
  window holds between a page and 500 items. Everything updated inside a window
  is read, so its order is exact. Reading only the first 500 by creation was
  rejected: older items would never be listed.
- **The cursor says how far the pages have got**: an `updated_at` instant, the
  last item returned at that instant (or none, meaning the whole instant and
  everything after it is done), and the first answer's total. The next page asks
  `before` that instant and skips what is at or ahead of the cursor. An item
  updated between pages moves ahead of it, so it is not repeated.
- **Merged requests share a floor.** A windowed request is complete only down to
  its `since`, so the page stops at the latest such floor. A page that stops
  there moves the cursor to the floor, which guarantees progress when a whole
  window was already returned (items sharing a second). If nothing was new, the
  source reads again below the floor, a few times, before answering empty.
- **Page count comes from the first answer's length**, so a server cap under 50
  is followed. Without `X-Total-Count`, pages are read until a short one.
- **Times are compared as instants**, since Gitea writes them with the server's
  UTC offset.
- **A total that drops mid-read means reading again**, once: an item leaving the
  set shifts later ones onto a page already read.
- **Unplaceable items are left out** before paging (no number, no readable
  update time, an impossible repository name), so they cannot spoil the cursor.
- **Nothing is cached in the extension.** The host already keeps pages for 60
  seconds.

## Risks / Trade-offs

- More requests per page (up to about ten per involvement filter, plus window
  probes above 500 items) → parallel reads, and `before` shrinks the set on
  later pages. The host gives a query 15 seconds; a server slow enough to
  exceed it shows as that source failing.
- The host's badge counts ask for a page of one item and pay for the same read.
- More than 500 items updated within one second cannot be windowed → that
  second is read whole, up to 100 pages.
