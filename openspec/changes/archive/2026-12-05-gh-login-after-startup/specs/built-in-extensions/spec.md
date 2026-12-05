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

The extension SHALL pick up a `hosts.yml` that is created, changed, replaced or
removed while it runs, without being restarted. A read that fails, including
because the file does not exist, SHALL NOT be remembered: the next credential or
account lookup SHALL read the file again. A `hosts.yml` or `gh` token the origin
rejected SHALL stay unused until `hosts.yml` changes.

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

#### Scenario: gh signed in after the extension started

- **WHEN** `hosts.yml` did not exist when the extension started, and the user
  then runs `gh auth login` and chooses **Check again** in the GitHub
  extension's Settings
- **THEN** the account from that login is listed, and the next status refresh
  uses its token, without restarting the extension

#### Scenario: hosts.yml replaced or removed

- **WHEN** `hosts.yml` is replaced by renaming a new file over it, more than
  once, or is deleted and later written again
- **THEN** the extension uses the login in the latest file on its next lookup,
  uses no `hosts.yml` login while the file is absent, and picks up later edits
  too

#### Scenario: New gh token after a rejection

- **WHEN** the origin answered 401 to a `hosts.yml` or `gh` token, and `gh`
  then writes a new login to `hosts.yml`
- **THEN** the extension uses the new token on its next lookup, while an
  unchanged file never offers the rejected token again

#### Scenario: Account switched in gh

- **WHEN** `gh` switches the login for a host to a different account
- **THEN** the GitHub forge source lists the new account's login and
  organisations, not the previous account's
