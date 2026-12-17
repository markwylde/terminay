## MODIFIED Requirements

### Requirement: Forge extensions claim their own remotes

Each forge source SHALL claim a remote only when the remote's origin is one it
detects as its forge by the same rules its worktree insight source uses, and
SHALL return the repository's owner and name from the remote path. When the
source's detection could not reach the remote's origin, the claim SHALL fail
instead of claiming nothing, so Terminay asks again later. When detection
reaches the origin and finds a different forge, the source SHALL claim nothing.
A source SHALL ask an origin it could not reach again no sooner than 45
seconds later, and SHALL claim `github.com` remotes without asking.

#### Scenario: Gitea remote over SSH

- **WHEN** Terminay asks the Gitea source to claim
  `ssh://git@git.example.net:4222/owner/repo.git` and
  `https://git.example.net/api/v1/version` returns a version
- **THEN** the source claims `owner/repo` on `https://git.example.net`

#### Scenario: GitHub remote asked of Gitea

- **WHEN** Terminay asks the Gitea source to claim `git@github.com:owner/repo.git`
- **THEN** the source claims nothing

#### Scenario: Gitea origin unreachable

- **WHEN** Terminay asks the Gitea source to claim
  `ssh://git@git.example.net:4222/owner/repo.git` and
  `https://git.example.net/api/v1/version` cannot be reached
- **THEN** the claim fails, and a claim made more than a minute later, when the
  server answers with a version, returns `owner/repo` on
  `https://git.example.net`

#### Scenario: GitHub Enterprise Server origin unreachable

- **WHEN** Terminay asks the GitHub source to claim
  `git@ghe.example.net:owner/repo.git` and `https://ghe.example.net/api/v3/meta`
  cannot be reached
- **THEN** the claim fails, and a claim made more than a minute later, when the
  server answers as GitHub Enterprise Server, returns `owner/repo` on
  `https://ghe.example.net`

#### Scenario: Origin answers but is not the forge

- **WHEN** Terminay asks the Gitea source to claim
  `git@git.example.net:owner/repo.git` and
  `https://git.example.net/api/v1/version` answers 404
- **THEN** the source claims nothing
