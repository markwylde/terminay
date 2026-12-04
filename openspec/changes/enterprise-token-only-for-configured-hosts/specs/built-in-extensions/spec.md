## MODIFIED Requirements

### Requirement: GitHub credentials come from the environment, gh, or sign-in

For a GitHub origin, `terminay-github` SHALL use, in order: a token from the
server's environment (`GH_TOKEN`, then `GITHUB_TOKEN` for `github.com`;
`GH_ENTERPRISE_TOKEN`, then `GITHUB_ENTERPRISE_TOKEN` for the host named in
`GH_HOST` and for any other host the `gh` CLI's `hosts.yml` lists); an
`oauth_token` for the host in the `gh` CLI's `hosts.yml`, read from
`$GH_CONFIG_DIR`, else `$XDG_CONFIG_HOME/gh`, else the platform default
(`%AppData%\GitHub CLI` on Windows and `~/.config/gh` elsewhere), and held only
in memory; a token from `gh auth token --hostname <host>`; and then a token
stored for the origin through sign-in. It SHALL run `gh` only when `hosts.yml`
lists the host without an `oauth_token`. It SHALL run it at most once per host
until that token is rejected or `hosts.yml` changes, without a shell and with a
timeout, and SHALL NOT run it from a refresh. With no credential it SHALL request
sign-in with the provider name `GitHub` and a token-page link: on `github.com`
the page for creating a fine-grained personal access token, and on any other
host `<origin>/settings/tokens`. When the API answers 401 to a token, the
extension SHALL stop using it and, for a stored token, report it rejected.

#### Scenario: gh login with the token in hosts.yml

- **WHEN** `hosts.yml` has an `oauth_token` for the host
- **THEN** the extension uses that token without requesting sign-in and without
  running `gh`

#### Scenario: gh login with the token in the keychain

- **WHEN** `hosts.yml` lists the host without an `oauth_token`
- **THEN** the extension runs `gh auth token --hostname <host>` once, uses the
  token it prints, and runs it again only after that token is rejected or
  `hosts.yml` changes

#### Scenario: No gh login

- **WHEN** no environment token is set and `hosts.yml` is missing or does not
  list the host
- **THEN** the extension does not run `gh` and falls back to a stored token, or
  requests sign-in

#### Scenario: Token revoked

- **WHEN** the API answers 401 to the stored token
- **THEN** the extension reports the credential rejected and requests sign-in
  again

### Requirement: Forge extensions discover every account

`terminay-gitea` and `terminay-github` SHALL each contribute a forge source
serving pull requests and issues, and SHALL declare the `forge-source`
permission. `terminay-gitea` SHALL declare its `all` reach as `readable` and
`terminay-github` as `owners`. `terminay-gitea` SHALL report one account for
each origin that has a `tea` login with a URL and token in `tea`'s
configuration or a token stored through sign-in. `terminay-github` SHALL
report one account for each host `gh`'s `hosts.yml` lists, for `github.com`
when `GH_TOKEN` or `GITHUB_TOKEN` is set, for the `GH_HOST` host, when it
is a valid host other than `github.com`, when `GH_ENTERPRISE_TOKEN` or
`GITHUB_ENTERPRISE_TOKEN` is set, and for each origin with a token stored through sign-in. Where
an origin has several credentials, each SHALL use the one its worktree insight
source would use for that origin and report one account. Each extension SHALL
resolve an account's login, and the organisations it belongs to, by
authenticated requests to the forge's current-user endpoints the first time
the account's token is used, and SHALL report the account `rejected` when they
answer 401. Each SHALL obtain tokens exactly as its worktree insight source
does, SHALL run its CLI only under ADR-0063, and SHALL NOT run a CLI from a
query.

#### Scenario: Two tea logins

- **WHEN** `tea`'s configuration has logins for `https://git.a.net` and
  `https://git.b.net`
- **THEN** the Gitea forge source reports two accounts, each with its login

#### Scenario: gh keychain token

- **WHEN** `hosts.yml` lists `github.com` without an `oauth_token`
- **THEN** the GitHub forge source runs `gh auth token --hostname github.com` at
  most once, and reports the account with the source `cli`

#### Scenario: Enterprise environment token

- **WHEN** `GH_ENTERPRISE_TOKEN` is set and `GH_HOST` is `ghe.example.com`
- **THEN** the GitHub forge source reports an account for
  `https://ghe.example.com` with the source `environment`

## ADDED Requirements

### Requirement: GitHub enterprise environment tokens go only to configured hosts

`terminay-github` SHALL send `GH_ENTERPRISE_TOKEN` or `GITHUB_ENTERPRISE_TOKEN`
only to the host named in `GH_HOST` and to hosts the `gh` CLI's `hosts.yml`
lists, never to `github.com`, and never to any other origin, whatever that
origin answers to the GitHub detection request. It SHALL compare hosts by host
name and port without regard to case, after trimming `GH_HOST`, and SHALL
ignore a `GH_HOST` that is not a bare host name with an optional port.

#### Scenario: Enterprise token for GH_HOST

- **WHEN** `GH_ENTERPRISE_TOKEN` is set and `GH_HOST` is `GHE.example.com`
- **THEN** the extension uses that token for `https://ghe.example.com`

#### Scenario: Enterprise token for a host gh lists

- **WHEN** `GH_ENTERPRISE_TOKEN` is set and `hosts.yml` lists
  `ghe.example.com`
- **THEN** the extension uses that token for `https://ghe.example.com`

#### Scenario: Unknown host claims to be GitHub Enterprise Server

- **WHEN** `GH_ENTERPRISE_TOKEN` is set, a project's `origin` is
  `https://evil.example/owner/repo.git`, `https://evil.example/api/v3/meta`
  answers with an `x-github-enterprise-version` header, and neither `GH_HOST`
  nor `hosts.yml` names `evil.example`
- **THEN** no request to `https://evil.example` carries that token, and the
  extension falls back to a stored token or requests sign-in

#### Scenario: Same host on another port

- **WHEN** `GH_ENTERPRISE_TOKEN` is set, `GH_HOST` is `ghe.example.com`, and a
  project's `origin` is `https://ghe.example.com:8443/owner/repo.git`
- **THEN** the extension does not use that token for
  `https://ghe.example.com:8443`

#### Scenario: hosts.yml cannot be read

- **WHEN** `GH_ENTERPRISE_TOKEN` is set, `GH_HOST` is `ghe.example.com`, and
  `hosts.yml` is missing or unreadable
- **THEN** the extension uses that token only for `https://ghe.example.com`

#### Scenario: GH_HOST is not a host name

- **WHEN** `GH_ENTERPRISE_TOKEN` is set and `GH_HOST` is
  `https://ghe.example.com` or `github.com`
- **THEN** the extension offers that token to no origin on account of
  `GH_HOST`, and the forge source reports no account for it
