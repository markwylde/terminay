## MODIFIED Requirements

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

A source SHALL list each origin it knows and holds a credential for, whether or
not the origin answers. An origin that cannot be asked, other than by refusing
the credential, SHALL keep its account `ready` with the login and owners last
learned, and its queries SHALL fail as that source's failure. One origin that
does not answer SHALL NOT delay the account list past the host's call limit.
The service SHALL NOT report that no account is set up when a source's accounts
could not be listed.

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

#### Scenario: The only forge is unreachable

- **WHEN** the one account's server cannot be reached or answers 500
- **THEN** the account is still listed and a query to it fails

#### Scenario: One of two accounts hangs

- **WHEN** one of two accounts' servers accepts a request and never answers
- **THEN** both accounts are listed within the host's call limit

#### Scenario: Login never learned

- **WHEN** an origin has not yet answered who its credential belongs to
- **THEN** its account is listed with the login `tea` records for a Gitea
  origin, or otherwise `unknown`, and no owners

#### Scenario: Account list fails

- **WHEN** a source's account list fails and no other source has an account
- **THEN** the list names that source as failed and does not say no account is
  set up
