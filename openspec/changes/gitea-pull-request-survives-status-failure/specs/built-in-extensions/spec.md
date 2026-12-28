## MODIFIED Requirements

### Requirement: Gitea forge queries

`terminay-gitea` SHALL answer each query with HTTPS requests to
`<origin>/api/v1/repos/issues/search` with `type` set to `pulls` or `issues`,
mapping `reviewRequested` to `review_requested=true`, `authored` to
`created=true`, `assigned` to `assigned=true`, and `mentioned` to
`mentioned=true`; `involved` SHALL merge the authored, assigned, mentioned, and
review-requested results without duplicates; `all` SHALL send no involvement
filter. A query naming owners SHALL send one request per owner with `owner`.
A query naming repositories SHALL request each repository's
`/repos/{owner}/{repo}/pulls` or `/issues` listing instead. When one query
needs several requests, the source SHALL merge their results.
Results SHALL be ordered by most recently updated first, within a page and
from one page to the next, although Gitea's search answers by creation date.
Every match SHALL be reachable by further pages, and no item SHALL be returned
on two pages.
State `merged` SHALL request closed pull requests and keep those that were
merged, and MAY return a page with fewer items than asked for, with a next
cursor. Checks for a pull request summary SHALL come from the head commit's
combined status, mapped as the worktree insight source maps it. A pull request
whose combined status cannot be read SHALL be listed and opened with its
branches and no checks summary, and the source SHALL give up on such requests
soon enough to answer within Terminay's 15-second forge call limit. Detail SHALL
come from the item's endpoint and its comments endpoint. A 401 SHALL mark the
account rejected.

#### Scenario: Needs my review

- **WHEN** Terminay queries Gitea pull requests with scope `reviewRequested` and
  state `open`
- **THEN** the source requests `/repos/issues/search?type=pulls&state=open&review_requested=true`

#### Scenario: Merged pull requests

- **WHEN** Terminay queries Gitea pull requests with state `merged`
- **THEN** only closed pull requests that were merged are returned

#### Scenario: Involved over several pages

- **WHEN** Terminay asks for the second page of Gitea pull requests with scope
  `involved`
- **THEN** the second page continues after the last pull request of the first,
  and no pull request appears on both pages

#### Scenario: An old item with new activity

- **WHEN** 30 open pull requests match, the oldest was updated last, and the
  page size is 20
- **THEN** the oldest is the first item of the first page

#### Scenario: More matches than are read at once

- **WHEN** more items match than the source reads at once and every page is
  read in turn
- **THEN** the pages together hold every item once, most recently updated first

#### Scenario: Items updated in the same second

- **WHEN** more items than one page holds were updated in the same second
- **THEN** the following pages return the rest and then older items

#### Scenario: An item updated between pages

- **WHEN** an item already returned is updated before the next page is asked for
- **THEN** the next page does not return it again

#### Scenario: Combined status cannot be read

- **WHEN** the combined status request for one open or draft pull request's head
  commit answers with an error or does not answer, and the pull request itself
  is read
- **THEN** within 15 seconds the pull request is listed, and opens, with its head
  and base branches and no checks summary, and other pull requests keep theirs
