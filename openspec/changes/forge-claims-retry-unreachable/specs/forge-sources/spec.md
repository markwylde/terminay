## ADDED Requirements

### Requirement: Claim answers are kept only while they hold

The forge service SHALL NOT keep a failed claim, SHALL keep a claim that
answered nothing for at most 60 seconds, and SHALL keep a claim that answered
with a repository until the source's state is dropped.

#### Scenario: A remote no source claims

- **WHEN** no source claims a project's remote and a client asks for that
  project's claims again within 60 seconds, and again after 60 seconds
- **THEN** the second ask is answered from memory and the third asks each
  source about that remote again

#### Scenario: A claim that failed

- **WHEN** a source's claim for a project's remote fails and, after the service
  has stopped asking again on its own, a client asks for that project's claims
- **THEN** the source is asked about that remote again

### Requirement: Unanswered claims are asked again

When a claim for an open project's remote fails, the forge service SHALL ask it
again on its own after 1, 2, 4, 8, 10 and 10 minutes, at most six asks, and
SHALL stop once the claim answers, no open project has the remote, the source is
unregistered, or the service stops. While a retry waits, a client's request
SHALL treat the remote as unclaimed without asking the source.

#### Scenario: Forge stays unreachable

- **WHEN** a claim keeps failing
- **THEN** the service asks again after 1, 2, 4, 8, 10 and 10 minutes, then
  not again until a client asks, and a failure of that ask starts the six asks
  again

#### Scenario: Client asks while the forge is unreachable

- **WHEN** a client asks for a project's claims while a failed claim for its
  remote waits to be asked again
- **THEN** the answer leaves that remote unclaimed and the source is not asked

#### Scenario: Retried claim answers nothing

- **WHEN** a claim that was asked again answers nothing
- **THEN** the service stops asking and tells clients nothing

#### Scenario: Project closed while its forge is unreachable

- **WHEN** a project whose remote's claim keeps failing is closed
- **THEN** the service stops asking the sources about that remote

### Requirement: A claim answered on retry is announced

When a claim the service asked again answers with a repository, the service
SHALL drop the source's cached accounts and tell clients that each open project
with that remote changed, so they read its claims again.

#### Scenario: Forge unreachable at start

- **WHEN** a project's remote is on a self-hosted Gitea that cannot be reached
  when Terminay Server starts, and becomes reachable a few seconds later
- **THEN** within about a minute the service asks the Gitea source again, the
  claim answers with the repository, and clients are told the project changed

#### Scenario: Two projects share the remote

- **WHEN** two open projects have the same remote and its retried claim answers
  with a repository
- **THEN** clients are told that each of the two projects changed

## MODIFIED Requirements

### Requirement: Forge source contribution and registration

A package SHALL declare each forge source under `contributes.forgeSources`.
Each declaration SHALL carry a namespaced source id, a display name, an
optional description, the item kinds it serves (`pullRequest`, `issue`, or
both), and what its `all` scope reaches: `readable` (every repository the
account can read) or `owners` (the account's own and its organisations'
repositories). At activation the extension SHALL register each declared source
through `context.forges.registerSource(id, runtime)`, which SHALL return a
disposable registration. Registration SHALL be refused for an undeclared id, a
duplicate id, a registration after deactivation, or an extension that does not
declare the `forge-source` permission.

The runtime SHALL implement:

- `accounts(signal)`: the accounts the source can act as, at most one per
  origin, each with an HTTPS origin, a login, where its credential came from
  (`environment`, `cli-config`, `cli`, or `sign-in`), a state (`ready` or
  `rejected`), and the owners it can act for (its login and at most 49
  organisations);
- `claim(remote, signal)`: given a remote name and URL, the repository it maps
  to on one of the source's origins, as an origin, owner, and name; nothing
  when the remote is not on the source's forge; or a failure when the source
  cannot tell, for example because the forge could not be reached;
- `query(query, signal)`: one page of item summaries for one account's query;
- `detail(reference, signal)`: one item's detail.

The runtime MAY also implement `image(reference, url, signal)`: one image an
item's body or comments refer to, as its bytes and media type. Registration
SHALL be refused when `image` is present and is not a function.

#### Scenario: Registering a declared source

- **WHEN** an extension with the `forge-source` permission registers a forge
  source id its manifest declared
- **THEN** the registration is accepted and returns a disposable registration

#### Scenario: Missing permission

- **WHEN** an extension without the `forge-source` permission registers a forge
  source
- **THEN** the registration is refused

#### Scenario: Undeclared kind

- **WHEN** a source declared only for `pullRequest` is queried
- **THEN** Terminay never sends it an `issue` query

#### Scenario: Source without images

- **WHEN** a registered source does not implement `image`
- **THEN** its registration is accepted and every image request for it is
  answered as not found, without a network failure being reported

#### Scenario: Claim the source cannot answer

- **WHEN** a source is asked to claim a remote whose forge it cannot reach
- **THEN** the claim fails instead of answering nothing

### Requirement: Forge accounts

Terminay SHALL list each forge source's accounts in that extension's Settings,
naming the origin, the login, and where the credential came from. A source
SHALL report one account per origin, using the credential its worktree insight
source would use for that origin; another credential it finds for the same
origin SHALL NOT add a second account. An account whose credential the forge
rejected SHALL be shown as such with a **Sign in…** action that collects a
token through the existing sign-in prompt. **Add account…** SHALL collect an
HTTPS origin and a token, SHALL ask the source to claim the origin before
storing anything, SHALL tell the user the origin could not be reached when no
claim answered with it and at least one claim failed, and SHALL store the token in
the server vault bound to the extension and origin. An account a source discovers from a CLI configuration
SHALL NOT be removable in Terminay; an account added through sign-in SHALL be
removable, which deletes its vault binding.

#### Scenario: tea login discovered

- **WHEN** `tea`'s configuration has a login for `https://git.example.net`
- **THEN** Settings › Extensions › Gitea lists `git.example.net` with its login
  and says it came from the tea configuration

#### Scenario: Two credentials for one origin

- **WHEN** `tea`'s configuration has two logins for `https://git.example.net`
- **THEN** one account is listed for that origin

#### Scenario: Adding an origin the source does not claim

- **WHEN** a user adds `https://example.com` to the Gitea extension and the
  origin is not a Gitea server
- **THEN** nothing is stored and the user is told the origin is not a Gitea
  server

#### Scenario: Adding an origin that cannot be reached

- **WHEN** a user adds `https://git.example.net` to the Gitea extension and the
  server cannot be reached
- **THEN** nothing is stored and the user is told the origin could not be
  reached, not that it is not a Gitea server
