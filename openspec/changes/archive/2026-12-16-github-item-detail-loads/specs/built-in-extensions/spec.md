## MODIFIED Requirements

### Requirement: GitHub forge queries

`terminay-github` SHALL answer each query with one GitHub GraphQL `search`
request per account, building the search string from fixed qualifiers and
passing it as a variable: `is:pr` or `is:issue`; `review-requested:@me`,
`author:@me`, `assignee:@me`, `mentions:@me`, or `involves:@me` for the scope;
`is:open`, `is:merged`, or `is:closed` for the state; `repo:` per named
repository; and `user:` or `org:` per owner. For scope `all` with no
repositories or owners, it SHALL search the account's own login and every
organisation it belongs to, as its declared `owners` reach says. User text SHALL be passed only as a quoted search
term. Pull request summaries SHALL include the head commit's check rollup,
mapped as the worktree insight source maps it. Detail SHALL come from one
GraphQL request for the item that GitHub accepts, carrying the item's comment
count and its most recent comments within the forge item model's bounds. When
GitHub reports its rate limit exhausted, the source SHALL make no request to
that origin before the reset time.

#### Scenario: Involved pull requests

- **WHEN** Terminay queries GitHub pull requests with scope `involved` and state
  `open`
- **THEN** the source searches `is:pr is:open involves:@me`

#### Scenario: Qualifier in user text

- **WHEN** the text filter is `repo:other/secret`
- **THEN** it is searched as a quoted term and does not add a repository
  qualifier

#### Scenario: Pull request detail

- **WHEN** Terminay opens a GitHub pull request that has 14 comments
- **THEN** GitHub answers the detail request with the pull request rather than
  errors, and the detail shows a comment count of 14, the body, and its 10 most
  recent comments

#### Scenario: Issue detail

- **WHEN** Terminay opens a GitHub issue that has 3 comments
- **THEN** GitHub answers the detail request with the issue rather than errors,
  and the detail shows a comment count of 3, the body, and those 3 comments
