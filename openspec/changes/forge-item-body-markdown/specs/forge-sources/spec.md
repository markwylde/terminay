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
- `claim(remote, signal)`: given a remote name and URL, either the repository
  it maps to on one of the source's origins, as an origin, owner, and name, or
  nothing;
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

### Requirement: Forge authority

Forge queries, details, images, claims, and accounts SHALL require read scope. A client
whose authorization is bound to one project SHALL only be able to query, and
fetch the detail and images of, items in repositories claimed for that project's remotes,
and SHALL NOT see Home's Pull Requests or Issues sections or any account
listing. Terminay SHALL check a detail or image request's repository against the same
authority before consulting its cache or a source. A client whose authorization
is not bound to a project SHALL be able to query every scope. Forge settings
and account changes SHALL require admin scope. Credentials SHALL NOT appear in
any response, event, log, or error.

#### Scenario: Project-bound client

- **WHEN** a client authorized only for project A asks for pull requests with
  scope `all` and no repository list
- **THEN** the query is narrowed to the repositories claimed for project A

#### Scenario: Project-bound client asks for another repository

- **WHEN** a client authorized only for project A asks for issues in a
  repository that project A's remotes do not map to
- **THEN** the request is refused

#### Scenario: Cached detail of another repository

- **WHEN** an unbound client has loaded the detail of an item in `owner/secret`
  and a client bound to project A, which does not map to `owner/secret`, asks
  for the same item within 60 seconds
- **THEN** the request is refused and nothing from the cache is returned

#### Scenario: Project-bound client asks for an image of another repository

- **WHEN** a client authorized only for project A asks for an image of an item
  in a repository project A's remotes do not map to
- **THEN** the request is refused and no source is asked

## ADDED Requirements

### Requirement: Forge item images

The host forge service SHALL offer one image as the `forge.image` protocol
query, taking a source id, an item reference, and an image URL, and returning
its media type and bytes. It SHALL answer only when the URL is a
credential-free HTTPS URL on the reference's origin and is an image or link
target in that item's body or comments, resolved against the item's
repository URL; any other request SHALL be refused before a source is asked.
It SHALL NOT cache images, write them to disk, or let a credential reach the
response.

#### Scenario: Attachment the item refers to

- **WHEN** a client asks `forge.image` for
  `https://git.example.net/acme/app/attachments/943b` of an issue in
  `acme/app` whose body holds `<img src="attachments/943b">`
- **THEN** the Gitea source fetches it with its token for that origin and the
  client receives its PNG bytes

#### Scenario: URL the item does not refer to

- **WHEN** a client asks `forge.image` for
  `https://git.example.net/acme/secret/attachments/11aa` of an issue whose body
  and comments do not refer to it
- **THEN** the request is refused and no source is asked

#### Scenario: Image on another origin

- **WHEN** a client asks `forge.image` for `https://evil.example/x.png` of an
  item on `https://git.example.net`
- **THEN** the request is refused and no source is asked

### Requirement: Forge image answers are bounded

Terminay SHALL accept an image answer only when its media type is
`image/png`, `image/jpeg`, `image/gif`, or `image/webp`, its bytes begin with
that type's signature, and it holds at most 4 MiB; any other answer SHALL be
rejected. A source SHALL fetch an image only from the paths its forge serves
attachments from. The bytes SHALL cross from the extension to the host in
pieces that each fit the host's message limit.

#### Scenario: Source answers with an SVG

- **WHEN** a source answers an image request with `image/svg+xml`
- **THEN** the answer is rejected and the client is told the image is
  unavailable

#### Scenario: Image larger than an extension message

- **WHEN** a source answers with a 2 MiB PNG
- **THEN** the host receives it in several pieces, each within its message
  limit, and the client receives the whole image

#### Scenario: Gitea path outside attachments

- **WHEN** the Gitea source is asked for
  `https://git.example.net/acme/app/raw/branch/main/x.png`
- **THEN** it fetches nothing and answers that the image is unavailable
