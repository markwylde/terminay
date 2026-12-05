## MODIFIED Requirements

### Requirement: Host forge service

Terminay Server SHALL own a forge service. For each query a client makes, the
service SHALL ask every enabled source that serves the kind, once per account,
and SHALL merge the valid items into one list ordered by most recently updated
first, removing an item that two accounts both return. The service SHALL
return at most the requested page size and SHALL return an item only when no
source that still has further pages could return a more recently updated one.
The service SHALL also end a page before the complete `query_result` header
that would carry the page, including its continuation token, exceeds a 48 KB
budget. A page SHALL hold at least one item while any remain, so an item that
alone exceeds the budget is returned on a page of its own. Items held back for
either reason SHALL be returned first on the next page. The client's
continuation SHALL be an opaque token issued by the service that records each
account's cursor and held-back items; a source's cursor SHALL NOT reach a
client. A merged page MAY be shorter than the page size.

The service SHALL keep each account's last valid page per query in memory for
at most 60 seconds and SHALL answer a repeat of the same query within that
time from memory unless the client asks for a fresh result. It SHALL drop a
source's cached pages when that source invalidates them, when its extension is
disabled or its host fails, or when its accounts or settings change. A result
that arrives for a call started before such a drop SHALL be discarded. Nothing
a source returns SHALL be written to disk.

#### Scenario: Two clients ask the same question

- **WHEN** two clients open Home › Pull Requests with the same scope within 60
  seconds
- **THEN** each source is asked once per account

#### Scenario: Explicit refresh

- **WHEN** a user activates Refresh on a list
- **THEN** every source is asked again, whatever the cache holds

#### Scenario: Merging two sources

- **WHEN** GitHub's first page ends with an item updated at 10:00 and has more
  pages, and Gitea returns an item updated at 09:00
- **THEN** the Gitea item is not returned until GitHub's next page shows that
  nothing more recent than 09:00 remains

#### Scenario: Extension disabled while a query runs

- **WHEN** the Gitea extension is disabled while a Gitea query is in flight
- **THEN** that query's result is discarded, its items disappear from every
  list, and nothing is kept for it

#### Scenario: A page larger than the byte budget

- **WHEN** a user's accounts have 50 open pull requests whose summaries,
  labels and worktree matches together encode to more than 48 KB
- **THEN** the first page holds the most recently updated ones that fit and
  carries a continuation, and loading more returns the rest in the same order
  without repeating or skipping any

#### Scenario: Paging across two accounts under the byte budget

- **WHEN** two accounts each return several pages of pull requests and the
  merged list is loaded page by page until no continuation remains
- **THEN** every page's header fits the 48 KB budget, and the pages together
  hold every item exactly once in most recently updated order

#### Scenario: One very large item

- **WHEN** the next item on its own makes the page's header exceed 48 KB
- **THEN** the page holds that item alone and carries a continuation if more
  remain
