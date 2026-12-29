# built-in-extensions Specification

## Purpose

Terminay ships its official extensions — Codex, Claude Code, Grok, OpenCode, omp, and TypeScript — as independently publishable npm packages that use only the public Extension API. Every server release contains verified, self-contained artifacts for them so a fresh server materializes and enables them without network access.

## Requirements

### Requirement: Public API boundary for built-in extensions

Terminay's official extensions SHALL live as independently publishable npm packages under the repository's top-level `extensions/` directory. The built-in agents extension and the TypeScript language extension SHALL use only the public `@terminay/extension-api`. They SHALL NOT import Server Core, Electron, renderer code, or private workspace modules. A repository boundary check SHALL fail when a built-in extension imports a private Terminay package or reaches a private source path. Public Node.js APIs and declared npm dependencies, native ones included, SHALL be valid extension implementation dependencies.

#### Scenario: Private import introduced

- **WHEN** a built-in extension imports a private Terminay package or reaches a private source path
- **THEN** the repository boundary check fails

#### Scenario: Permitted dependencies

- **WHEN** a built-in extension uses public Node.js APIs and its declared npm dependencies
- **THEN** the boundary check passes

### Requirement: Built-in status is a distribution property

Built-in status SHALL describe distribution, not a more privileged runtime tier. Users SHALL be able to disable any built-in extension.

#### Scenario: Runtime privileges compared

- **WHEN** a built-in extension runs alongside an externally installed extension
- **THEN** both run under the same permissions and runtime tier

#### Scenario: Disabling a built-in

- **WHEN** a user disables a built-in extension
- **THEN** the extension is disabled

### Requirement: Package identity and repository participation

Each directory below `extensions/` SHALL be one npm package with its own `package.json`, manifest, source, tests, README, licence, build output policy, and public-package conformance checks. `extensions/builtin-agents` SHALL publish `terminay-builtin-agents` under the extension id `com.terminay.builtin-agents`. `extensions/language-typescript` SHALL publish `terminay-language-typescript` under the extension id `com.terminay.language.typescript`. The directories SHALL participate in the repository's npm workspace graph while remaining packable and testable as ordinary public npm projects. Their runtime dependency on `@terminay/extension-api` SHALL follow the public peer and development dependency convention. Published packages SHALL contain no workspace-relative imports or undeclared files and SHALL pass conformance against their packed tarball.

#### Scenario: Packing a built-in package

- **WHEN** a built-in extension package is packed
- **THEN** the tarball contains no workspace-relative imports or undeclared files and passes conformance

#### Scenario: Workspace participation

- **WHEN** the repository workspace graph is resolved
- **THEN** each `extensions/` package participates while remaining independently packable and testable

#### Scenario: Built-in agents package identity

- **WHEN** the built-in agents extension is resolved
- **THEN** `extensions/builtin-agents` publishes `terminay-builtin-agents` under the extension id `com.terminay.builtin-agents`

#### Scenario: TypeScript language package identity

- **WHEN** the TypeScript language extension is resolved
- **THEN** `extensions/language-typescript` publishes `terminay-language-typescript` under the extension id `com.terminay.language.typescript`

### Requirement: Agent extension package documentation

The README of the built-in agents extension SHALL document:

- the harnesses it reports and the pinned `@markwylde/all-your-agents` version
- that version's capability matrix and stated limitations
- the per-harness switches
- the bounded snapshot fields that cross the extension boundary, and the privacy exclusions
- the MCP install targets and the configuration file each one changes
- platform assumptions, including the optional native process-watch dependency
- its test commands

#### Scenario: Reviewing an agent package README

- **WHEN** a reader opens the built-in agents extension's README
- **THEN** it documents the harnesses, pinned library version and capability matrix, per-harness switches, snapshot fields and privacy exclusions, MCP install targets and their files, platform assumptions, and test commands

### Requirement: Agent packages as reference implementations

The built-in agents extension SHALL be the reference implementation for a session source and for MCP install targets. Its tests and source SHALL use only the installed public SDK surface.

#### Scenario: Agent package tests

- **WHEN** the built-in agents package's tests and source are built
- **THEN** they compile and run against only the installed public SDK surface

### Requirement: Release artifact inventory

The release build SHALL pack each built-in extension and its production dependency closure into a deterministic artifact inventory. `terminay-language-typescript` SHALL be one of the packed built-ins, and its bundled TypeScript and language server SHALL be part of its production dependency closure. The inventory SHALL record extension id, npm package name, and exact version; manifest and Extension API compatibility; package and unpacked-file digests; production dependency lock and inventory digests; permissions and contributions; and the release identity that contains the artifact.

#### Scenario: Building a release

- **WHEN** the release build packs the built-in extensions
- **THEN** the inventory records extension id, package name, exact version, manifest and API compatibility, package and unpacked-file digests, dependency lock and inventory digests, permissions and contributions, and the containing release identity

#### Scenario: TypeScript language extension in the inventory

- **WHEN** the release build packs the built-in extensions
- **THEN** `terminay-language-typescript` appears in the inventory with its bundled TypeScript and language server inside its recorded production dependency closure

### Requirement: Identical artifacts across distributions

The same inventory format and package bytes SHALL be used by the Electron and standalone Terminay Server archives, for every built-in. Release assembly SHALL fail when a built-in:

- is missing, stale, or non-conformant
- requires an install lifecycle script
- carries a native module with no prebuilt binary for one of the supported distribution targets
- differs between server distributions
- imports a private API

No build SHALL silently fetch a built-in extension from npm.

#### Scenario: Distribution drift

- **WHEN** the built-in package bytes or inventory differ between the Electron and standalone archives
- **THEN** release assembly fails

#### Scenario: Non-conformant or stale built-in

- **WHEN** a built-in is missing, stale, non-conformant, requires an install lifecycle script, or imports a private API
- **THEN** release assembly fails

#### Scenario: Native dependency for the target

- **WHEN** a built-in's production closure includes a native module with prebuilt binaries for every supported distribution target
- **THEN** release assembly accepts it, records it in the inventory, and ships the same bytes in every distribution

#### Scenario: No implicit npm fetch

- **WHEN** a release is built
- **THEN** no built-in extension is silently fetched from npm

### Requirement: Built-ins use the ordinary extension runtime

Built-ins SHALL use the normal immutable extension-slot format, public manifest validation, extension host, IPC protocol, permissions, crash isolation, and compatibility checks.

#### Scenario: Loading a built-in

- **WHEN** a built-in extension is loaded
- **THEN** it passes the same manifest validation, permission model, IPC protocol, crash isolation, and compatibility checks as any other extension

### Requirement: First-run materialization

On first start, the server SHALL materialize the release's verified artifacts into server-owned slots and SHALL record their origin as `built-in`. Materialization SHALL be idempotent and crash-safe. A clean Electron or standalone-server installation SHALL expose both built-ins, `terminay-builtin-agents` and `terminay-language-typescript`, without npm or network access.

#### Scenario: Clean installation

- **WHEN** a clean Electron or standalone server starts for the first time
- **THEN** the built-in agents and TypeScript language extensions are materialized from verified release artifacts without npm or network access

#### Scenario: Interrupted materialization

- **WHEN** materialization is interrupted and the server restarts
- **THEN** materialization completes idempotently without corrupt slots

### Requirement: Default enablement and persistent user choice

Every built-in SHALL be enabled by default unless the server already has an explicit user choice for that extension id. Disablement SHALL persist across application and server upgrades. A release MAY provide a newer built-in slot, but startup SHALL NOT silently re-enable an extension, change an explicitly selected external version, or hot-swap a slot beneath a live provider.

#### Scenario: Default enablement

- **WHEN** a server has no explicit choice for a built-in extension id
- **THEN** that extension is enabled by default

#### Scenario: Disabled built-in after upgrade

- **WHEN** a user disables a built-in and then upgrades the application or server
- **THEN** the extension remains disabled

#### Scenario: Newer slot on startup

- **WHEN** a release provides a newer built-in slot
- **THEN** startup does not silently re-enable the extension, change an explicitly selected external version, or hot-swap the slot beneath a live provider

### Requirement: Live reconciliation

Reconciliation SHALL be a supported live server lifecycle. If a verified release artifact materializes an enabled active built-in after the extension manager is already running, the server SHALL activate that exact slot before it reports reconciliation complete. Provider and agent-provider contributions SHALL become visible together only after that host is running. A failed activation SHALL be recorded as that extension's explicit failed runtime state, and the UI SHALL NOT call an enabled-but-unhosted record `installed`. Reconciliation SHALL NOT restart an unchanged running provider and SHALL NOT swap a selected override beneath an active use.

#### Scenario: Artifact materializes while running

- **WHEN** a verified release artifact materializes an enabled active built-in after the extension manager is running
- **THEN** the server activates that exact slot before reporting reconciliation complete
- **AND** provider and agent-provider contributions become visible together once the host is running

#### Scenario: Activation fails

- **WHEN** activating a reconciled built-in fails
- **THEN** the extension is recorded in an explicit failed runtime state and is not shown as `installed`

#### Scenario: Unchanged provider

- **WHEN** reconciliation encounters an unchanged running provider or a selected override in active use
- **THEN** it neither restarts the provider nor swaps the override

### Requirement: Bundled slot as a rollback floor

The immutable artifact shipped with the current release SHALL NOT be physically removable through extension management. A user SHALL be able to disable it, install and select a compatible newer npm version, roll back to the release artifact, or remove the external override. Removing an override SHALL select the bundled slot and preserve the user's enabled or disabled choice. The server SHALL publish the committed registry revision and report a disabled extension as stopped. For an enabled extension, the server SHALL activate the bundled slot and record any activation failure while keeping the bundled slot selected.

#### Scenario: Attempting to remove a built-in

- **WHEN** a user attempts to remove the bundled artifact through extension management
- **THEN** the removal is refused and disable, override, and rollback remain available

#### Scenario: Remove an override while the extension is disabled

- **WHEN** the user removes the npm override of a disabled built-in extension
- **THEN** the command reports the bundled version as stopped and the
  extension remains disabled, with any prior runtime failure cleared and the committed revision published

#### Scenario: Removing an npm override

- **WHEN** the user removes the npm override of an enabled built-in extension
- **THEN** the server activates the bundled slot and reports it as running
  when activation succeeds

#### Scenario: Bundled slot fails to activate after override removal

- **WHEN** removal of an enabled npm override selects the bundled slot and live activation fails
- **THEN** the extension stays enabled with the bundled slot selected and the command reports the activation failure

### Requirement: Failed built-in isolation and presentation

An incompatible or failed built-in SHALL be represented like any other failed extension and SHALL NOT prevent the server or unrelated extensions from becoming ready. Dependent extensions SHALL show the ordinary dependency failure. Built-in extensions SHALL appear once in Settings with a **Built in** and **Official** origin, and SHALL NOT appear as duplicate catalogue and installed entries.

#### Scenario: Incompatible built-in

- **WHEN** a built-in is incompatible or fails to activate
- **THEN** the server and unrelated extensions still become ready and dependent extensions show the ordinary dependency failure

#### Scenario: Settings listing

- **WHEN** a user views Settings
- **THEN** each built-in appears exactly once, marked **Built in** and **Official**

### Requirement: Re-evaluation when an agent host becomes available

When a session source becomes available — a newly reconciled or re-enabled host, or a harness switched on — it SHALL report every session live at that moment. Terminay SHALL bind each one to the terminal whose process tree owns it without restarting any terminal. Terminals owning no reported session SHALL remain on generic activity.

#### Scenario: New agent host activates

- **WHEN** a session source becomes available while an agent already runs in a Terminay terminal
- **THEN** that session is reported and bound to its terminal without restarting the terminal

#### Scenario: Newly matching provider

- **WHEN** a harness is switched on while its CLI already runs in a Terminay terminal
- **THEN** its session is reported and bound to that terminal without restarting the terminal

#### Scenario: No match

- **WHEN** a terminal owns no reported session
- **THEN** it remains on generic activity

### Requirement: Built-in extension acceptance outcomes

Installing or removing an npm override SHALL preserve a verified bundled rollback floor and the explicit enablement choice. Every built-in package SHALL pack, test, and typecheck using only `@terminay/extension-api` and its declared npm dependencies. Switching off one harness, or disabling the agents extension, SHALL NOT remove the Agents pane or break generic terminal activity.

#### Scenario: Override lifecycle

- **WHEN** a user installs and then removes an npm override for a built-in
- **THEN** the verified bundled rollback floor and the explicit enablement choice are preserved

#### Scenario: Package verification

- **WHEN** a built-in package is packed, tested, and typechecked
- **THEN** it succeeds using only `@terminay/extension-api` and its declared npm dependencies

#### Scenario: Independent agent disablement

- **WHEN** one harness is switched off
- **THEN** the Agents pane remains and generic terminal activity continues

### Requirement: Packaged runtime activation of built-in agent extensions

A packaged Electron application and a packaged standalone Terminay Server SHALL activate every staged built-in extension from their own packaged resource root, not from a development staging directory or repository source. A packaged runtime SHALL receive session snapshots from the packaged built-in agents extension, including its native process-watch dependency where the platform provides one, and SHALL reduce them in the agent store. The packaged lifecycle matrix SHALL cover:

- offline first run
- restart
- persisted disablement
- a compatible npm override
- rollback and removal to the bundled floor
- corrupted-artifact failure isolation

Packaging SHALL regenerate stale staged artifacts rather than accept a stale staging directory.

#### Scenario: Packaged resource root activation

- **WHEN** a packaged Electron or standalone server starts
- **THEN** every built-in extension activates from that distribution's packaged resource root

#### Scenario: Agent admission in a packaged runtime

- **WHEN** a fixture agent session is live on the machine of a packaged runtime
- **THEN** the packaged built-in agents extension reports it and it is reduced in the agent store

#### Scenario: Stale staged artifacts

- **WHEN** packaging finds staged built-in artifacts that no longer match their sources
- **THEN** the artifacts are regenerated before the package is produced

#### Scenario: Packaged lifecycle matrix

- **WHEN** the packaged lifecycle matrix runs
- **THEN** offline first run, restart, persisted disablement, compatible override, rollback to the bundled floor, and corrupted-artifact isolation all behave as specified

### Requirement: Supported-architecture release verification

Built-in extension artifacts SHALL be verified on the declared supported distribution matrix: Terminay Desktop on macOS arm64 and GNU/Linux x64, and standalone Terminay Server on GNU/Linux x64 and arm64. Verification SHALL run from a clean dependency install, SHALL assert the runtime and machine architecture it claims to prove, and SHALL NOT accept an emulated build as evidence for an architecture it did not natively execute. The Electron resource inventory and the standalone payload inventory SHALL be byte-identical.

#### Scenario: Architecture assertion

- **WHEN** a packaged built-in lifecycle job runs on a release runner
- **THEN** it asserts the runtime and machine architecture before running the offline lifecycle check

#### Scenario: Emulated build

- **WHEN** an architecture is exercised only through emulation
- **THEN** the run is not accepted as evidence for that architecture

#### Scenario: Inventory parity

- **WHEN** the Electron and standalone inventories for one release are compared
- **THEN** they are byte-identical and rehash to the same built-in packages

### Requirement: Development staging and admission of built-in extensions

The development launch path SHALL stage the packed built-in artifacts before Electron starts. It SHALL use the selected development resource root, not an installed-app resource root, for staging and discovery, and SHALL recover when the development artifact directory is absent. A development run SHALL show a real agent CLI running in the selected project's terminal in the Agents sidebar with its root, subagents, and live title changes. A stale installed or failed extension record for a built-in id SHALL NOT mask a newly materialized bundled floor. Ordinary startup failures SHALL remain visible as startup failures and SHALL NOT be classified as canonical persisted-workspace recovery.

#### Scenario: Development pre-stage

- **WHEN** the development command launches Electron
- **THEN** the packed built-ins are staged from the development resource root beforehand, and an absent artifact directory is recovered rather than fatal

#### Scenario: Development agent admission

- **WHEN** a supported agent CLI runs in a development run's selected terminal
- **THEN** its root, subagents, and live title changes appear in the Agents sidebar

#### Scenario: Stale failed record

- **WHEN** a stale installed or failed extension record exists for a built-in id
- **THEN** it does not mask the newly materialized bundled floor

#### Scenario: Startup failure classification

- **WHEN** an ordinary startup failure occurs
- **THEN** it is reported as a startup failure rather than as persisted-workspace recovery

### Requirement: Agent extension composition with the server host

The built-in agents extension SHALL contribute one session source and the MCP install targets for the agent clients it knows. At runtime its session source SHALL be composed with the server host that owns the project and terminal state. That host SHALL perform all project scoping and terminal binding.

#### Scenario: Agent composed with the server host

- **WHEN** the built-in agents extension activates
- **THEN** its session source publishes to the server host that owns project and terminal state, and that host alone scopes and binds sessions

#### Scenario: Provider contributes only an agent provider

- **WHEN** the built-in agents extension's manifest is validated
- **THEN** it contributes a session source and MCP install targets and no other kind

### Requirement: Disabling an agent extension is scoped to that extension

Disabling the built-in agents extension SHALL stop its session source immediately, retire every entry it published, and return affected terminals to generic activity fallback. It SHALL also make its MCP install targets unavailable. Switching off one harness SHALL retire only that harness's entries and stop reporting it, leaving the other harnesses unchanged. Disabling one extension SHALL NOT disable another.

#### Scenario: Agent extension disabled

- **WHEN** a user disables the built-in agents extension
- **THEN** its source stops, its entries are retired, affected terminals return to generic activity, and its MCP install targets become unavailable

#### Scenario: One harness switched off

- **WHEN** a user switches off the Grok harness
- **THEN** Grok entries are retired and no longer reported, and Claude Code, Codex, and oh-my-pi entries are unchanged

#### Scenario: Unrelated packages stay enabled

- **WHEN** a user disables the built-in agents extension
- **THEN** the TypeScript language extension and every other extension remain enabled

### Requirement: TypeScript language extension serves the bundled TypeScript by default

`terminay-language-typescript` SHALL contribute a language server for
TypeScript and JavaScript files (`.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`,
`.mjs`, `.cjs`). It SHALL run `typescript-language-server` against its bundled
TypeScript unless the project is opted in to its own, and SHALL report which it
used. Opening a file SHALL never by itself run code from the project. The real
`typescript-language-server` SHALL prove this in conformance tests.

#### Scenario: Project with its own TypeScript

- **WHEN** a language session starts for a project that has
  `node_modules/typescript/lib/tsserver.js` but is not opted in
- **THEN** `typescript-language-server` runs against the bundled TypeScript, the
  project's `tsserver.js` never runs, and the session reports that it used the
  bundled TypeScript

#### Scenario: Project without TypeScript

- **WHEN** a language session starts for a project with no TypeScript installed
- **THEN** the extension's bundled TypeScript is used and the session reports that
  it used the bundled TypeScript

#### Scenario: Conformance against the real language server

- **WHEN** the package's conformance tests run
- **THEN** they exercise the real `typescript-language-server` and assert
  diagnostics, completion, hover, and definition for `.ts`, `.tsx`, `.js`, and
  `.jsx` files, and assert that a project's own `tsserver.js` does not run unless
  the project is opted in

### Requirement: Gitea extension detects Gitea repositories

`terminay-gitea` SHALL contribute a worktree insight source. For each repository
context it SHALL derive an HTTPS origin from the `origin` remote, whether that
remote uses HTTPS, `ssh://`, or scp-style syntax, discarding any user and SSH
port. It SHALL treat the repository as Gitea only when an unauthenticated
request to `<origin>/api/v1/version` returns a version, and SHALL publish nothing
and request nothing for any other repository.

#### Scenario: SSH remote on a Gitea host

- **WHEN** a project's `origin` is `ssh://git@git.example.net:4222/owner/repo.git`
  and `https://git.example.net/api/v1/version` returns a version
- **THEN** the repository is treated as the Gitea repository `owner/repo` on
  `https://git.example.net`

#### Scenario: Non-Gitea remote

- **WHEN** the version probe fails or returns no version
- **THEN** the extension publishes no properties and requests no sign-in for that
  repository

### Requirement: Gitea credentials come from tea or sign-in

For a Gitea origin, `terminay-gitea` SHALL use, in order, a token from a `tea`
login whose URL matches the origin, read from the `tea` configuration file and
held only in memory, then a token stored for the origin through sign-in. It
SHALL NOT run the `tea` executable. With neither, it SHALL request sign-in for
the origin with a token-page link to `<origin>/user/settings/applications`. When
the origin rejects a token with 401, the extension SHALL stop using it and, for a
stored token, report it rejected.

The extension SHALL pick up a `tea` configuration file that is created, changed,
or replaced while it runs, without being restarted. A read that fails, including
because the file does not exist, SHALL NOT be remembered: the next credential or
account lookup SHALL read the file again. A `tea` token the origin rejected SHALL
stay unused until the configuration file changes.

#### Scenario: tea login present

- **WHEN** the `tea` configuration has a login for the origin
- **THEN** the extension uses that token without requesting sign-in and without
  running `tea`

#### Scenario: No credential

- **WHEN** neither a `tea` login nor a stored token exists for the origin
- **THEN** the extension requests sign-in for the origin

#### Scenario: Token revoked

- **WHEN** the origin answers 401 to the stored token
- **THEN** the extension reports the credential rejected and requests sign-in
  again

#### Scenario: tea signed in after the extension started

- **WHEN** the `tea` configuration file did not exist when the extension
  started, and the user then runs `tea login` and chooses **Check again** in the
  Gitea extension's Settings
- **THEN** the account from that `tea` login is listed without restarting the
  extension

#### Scenario: tea configuration replaced

- **WHEN** the `tea` configuration file is deleted and later written again, or
  replaced by renaming a new file over it, with a different login
- **THEN** the extension uses the new login's token on its next lookup, and
  picks up later edits to that file too

#### Scenario: New tea token after a rejection

- **WHEN** the origin answered 401 to a `tea` token, and `tea login` then writes
  a new token for that origin to the configuration file
- **THEN** the extension uses the new token on its next lookup, while an
  unchanged file never offers the rejected token again

### Requirement: Gitea status refresh is bounded

`terminay-gitea` SHALL use HTTPS requests to the Gitea API and SHALL NOT spawn
processes. Per repository context and refresh it SHALL list the repository's
open pull requests once and its most recently updated closed pull requests once,
and fetch one combined commit status per worktree on a
branch. A worktree's tracked branch is its configured upstream branch, or, when
none is configured, the remote branch of the same name. It SHALL refresh when a context is issued, when its
content changes, and when its project becomes active; otherwise it SHALL refresh
at most once every 10 seconds for an active project and once every 45 seconds
for any other. It SHALL schedule nothing for cancelled contexts, and SHALL widen
the interval after consecutive request failures.

#### Scenario: Several worktrees in one repository

- **WHEN** a repository context has five worktrees on branches and one detached
  worktree
- **THEN** one refresh makes two pull-request listing requests and five commit
  status requests

#### Scenario: Idle inactive project

- **WHEN** a project stays open, is not active, and nothing changes locally
- **THEN** the extension refreshes at most once every 45 seconds

#### Scenario: Active project

- **WHEN** a project is active in a client
- **THEN** the extension refreshes it at most once every 10 seconds

#### Scenario: Project gains focus

- **WHEN** a project becomes active
- **THEN** the extension refreshes it at once

#### Scenario: Project closed

- **WHEN** a repository context is cancelled
- **THEN** no further requests are made for it

### Requirement: Gitea pull request and checks mapping

`terminay-gitea` SHALL first match a worktree's local branch name to an matching
pull request in the selected repository. Only when there is no matching pull request
for that name SHALL it try the configured upstream branch. Within each branch,
an open pull request SHALL win over the most recently updated merged pull
request. Pull requests from a different head repository SHALL NOT match.
Missing head-repository metadata SHALL remain acceptable. Branch selection SHALL
precede publication validation; invalid publication fields SHALL suppress the PR
without selecting another branch. A head ref or head label equal to the candidate branch SHALL match, including
merged PRs whose deleted head branch is reported as `refs/pull/<number>/head`.
Detached worktrees SHALL have no matching pull request. The extension SHALL
publish the selected pull request with `merged` for a merged pull request and
`draft` for work-in-progress pull requests. A pull request closed
without being merged SHALL NOT be matched. It
SHALL map the commit statuses for the pull request head, or for the tracked
branch when there is no pull request, to checks: `success` to passed, `failure`
and `error` to failed, `pending` to pending, and `skipped` or `warning` to
skipped, each with the status's target URL.

#### Scenario: Worktree with an open pull request

- **WHEN** there is no matching local pull request and a worktree's upstream branch is the head of open pull request #287
- **THEN** the worktree's properties include pull request #287 with its URL and
  the checks for its head commit

#### Scenario: Worktree without a pull request

- **WHEN** neither local nor upstream branch matches an open or merged pull request and the upstream has commit statuses
- **THEN** the worktree's properties include checks and no pull request

#### Scenario: Branch without a configured upstream

- **WHEN** the default branch `main` has no configured upstream and the remote's
  `main` has commit statuses
- **THEN** the worktree's properties include the checks for the remote's `main`

#### Scenario: Worktree whose pull request was merged

- **WHEN** there is no matching local pull request and a worktree's upstream branch is the head of merged pull request #22
  and of no open pull request
- **THEN** the worktree's properties include pull request #22 with state
  `merged`

#### Scenario: Open pull request after a merged one

- **WHEN** there is no matching local pull request and a worktree's upstream branch is the head of merged pull request #22
  and open pull request #30
- **THEN** the worktree's properties include pull request #30 with state `open`

#### Scenario: Feature branch tracks the base branch

- **WHEN** local branch `feature` tracks `origin/main` and `feature` has open pull request #523
- **THEN** the worktree publishes #523 and the checks for its head commit

#### Scenario: Both names have pull requests

- **WHEN** local branch `feature` and its different upstream each have an matching pull request
- **THEN** the local branch's pull request wins regardless of listing order

#### Scenario: Differently named upstream fallback

- **WHEN** local branch `local` has no matching pull request and tracks `origin/feature` with open pull request #287
- **THEN** the worktree publishes #287 and its head commit checks

#### Scenario: Local merged pull request precedes upstream open pull request

- **WHEN** the local branch has a merged pull request and only its different upstream has an open pull request
- **THEN** the local branch's merged pull request wins

#### Scenario: Fork does not mask upstream fallback

- **WHEN** a local branch name matches only a pull request from a different head repository and its upstream has an matching pull request in the selected repository
- **THEN** the upstream pull request is selected

#### Scenario: Deleted local branch matches by label

- **WHEN** a merged local PR has head ref `refs/pull/22/head` and a head label equal to the local branch name, while its different upstream has an open PR
- **THEN** the local merged PR is selected

#### Scenario: Missing head repository metadata

- **WHEN** a PR's head branch matches the local branch and head repository metadata is absent
- **THEN** the PR is selected before any upstream match

#### Scenario: Invalid local publication fields

- **WHEN** a local branch match has an invalid publication URL and the upstream has a valid PR
- **THEN** the worktree publishes no PR instead of selecting the upstream PR

#### Scenario: Merged pull request whose branch was deleted

- **WHEN** merged pull request #311 reports head ref `refs/pull/311/head` and
  head label `fix/mention-menu-arrow-keys`, and a worktree tracks
  `fix/mention-menu-arrow-keys`
- **THEN** the worktree's properties include pull request #311 with state
  `merged`

### Requirement: GitHub extension detects GitHub repositories

`terminay-github` SHALL contribute a worktree insight source. For each
repository context it SHALL derive an HTTPS origin from the `origin` remote, or
the first remote when there is no `origin`, whether that remote uses HTTPS,
`ssh://`, or scp-style syntax, discarding any user and SSH port. It SHALL treat
`https://github.com` as GitHub without a probe, with its API at
`https://api.github.com`. For any other origin it SHALL treat the repository as
GitHub Enterprise Server only when an unauthenticated request to
`<origin>/api/v3/meta` answers with an `x-github-enterprise-version` header or
a JSON object with an `installed_version`, whatever its status, with its API
under `<origin>/api`. It SHALL publish nothing and request nothing for
any other repository.

#### Scenario: github.com over SSH

- **WHEN** a project's `origin` is `git@github.com:owner/repo.git`
- **THEN** the repository is treated as the GitHub repository `owner/repo` on
  `https://github.com` and no detection request is made

#### Scenario: GitHub Enterprise Server

- **WHEN** a project's `origin` is `https://ghe.example.com/owner/repo.git` and
  `https://ghe.example.com/api/v3/meta` returns an `installed_version`
- **THEN** the repository is treated as the GitHub repository `owner/repo` on
  `https://ghe.example.com`

#### Scenario: Private-mode GitHub Enterprise Server

- **WHEN** `<origin>/api/v3/meta` answers 401 with an
  `x-github-enterprise-version` header
- **THEN** the repository is treated as GitHub and the extension looks for a
  credential

#### Scenario: Non-GitHub remote

- **WHEN** the origin is not `github.com` and the meta probe fails, or answers
  with neither the header nor an `installed_version`
- **THEN** the extension publishes no properties and requests no sign-in for
  that repository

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

### Requirement: GitHub status refresh is bounded

`terminay-github` SHALL use HTTPS requests to the GitHub GraphQL API. Per
repository context and refresh it SHALL make one GraphQL request for every 50
distinct tracked branches, which returns those branches' open pull requests and
check rollups together, and SHALL pass branch names as query variables. A
worktree's tracked branch is its configured upstream branch, or, when none is
configured, the remote branch of the same name. It SHALL refresh when a context
is issued, when its content changes, and when its project becomes active;
otherwise it SHALL refresh at most once every 10 seconds for an active project
and once every 45 seconds for any other. It SHALL schedule nothing for cancelled
contexts, and SHALL widen the interval after consecutive request failures. When
GitHub reports its rate limit exhausted, it SHALL make no request to that origin
before the reset time GitHub reports.

#### Scenario: Several worktrees in one repository

- **WHEN** a repository context has five worktrees on branches and one detached
  worktree
- **THEN** one refresh makes exactly one GraphQL request

#### Scenario: Idle inactive project

- **WHEN** a project stays open, is not active, and nothing changes locally
- **THEN** the extension refreshes at most once every 45 seconds

#### Scenario: Active project

- **WHEN** a project is active in a client
- **THEN** the extension refreshes it at most once every 10 seconds

#### Scenario: Project gains focus

- **WHEN** a project becomes active
- **THEN** the extension refreshes it at once

#### Scenario: Rate limit exhausted

- **WHEN** GitHub answers with `x-ratelimit-remaining: 0` and a reset time
- **THEN** the extension makes no request to that origin until the reset time

#### Scenario: Project closed

- **WHEN** a repository context is cancelled
- **THEN** no further requests are made for it

### Requirement: GitHub pull request and checks mapping

`terminay-github` SHALL match a worktree to an open pull request whose head
branch equals the worktree's tracked branch and whose head repository is the
repository itself, and SHALL publish it as the worktree's pull request: `draft`
when GitHub reports it as a draft, otherwise `open`, with `mergeable` true for
`MERGEABLE`, false for `CONFLICTING`, and absent otherwise. It SHALL map the
check rollup of the pull request's head commit, or of the tracked branch's head
commit when there is no pull request, to checks. Check runs map as follows: not
completed to pending; `SUCCESS` to passed; `FAILURE`, `TIMED_OUT`, `CANCELLED`,
`STARTUP_FAILURE`, and `ACTION_REQUIRED` to failed; `NEUTRAL`, `SKIPPED`, and
`STALE` to skipped. Commit statuses map as follows: `SUCCESS` to passed;
`FAILURE` and `ERROR` to failed; `PENDING` and `EXPECTED` to pending. Each item
SHALL carry the check's details or target URL. Counts SHALL cover every check in
the rollup even when fewer items are listed.

#### Scenario: Worktree with an open pull request

- **WHEN** a worktree's upstream branch is the head of open pull request #42
- **THEN** the worktree's properties include pull request #42 with its URL and
  the checks for its head commit

#### Scenario: Pull request from a fork

- **WHEN** an open pull request's head branch has the worktree's branch name
  but its head repository is a fork
- **THEN** it is not the worktree's pull request

#### Scenario: Actions and commit statuses together

- **WHEN** a commit has two GitHub Actions check runs, one succeeded and one in
  progress, and one failed commit status
- **THEN** the worktree's checks are one passed, one pending, and one failed

#### Scenario: Branch without a configured upstream

- **WHEN** the default branch `main` has no configured upstream and the remote's
  `main` has checks
- **THEN** the worktree's properties include the checks for the remote's `main`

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

### Requirement: Agent launchers declare initial prompts

The built-in agents extension SHALL declare `initialPrompt: "positional"` on its
Claude Code and Codex launchers, whose programs accept an initial prompt as
their first positional argument, and on no other launcher.

#### Scenario: Claude Code launcher

- **WHEN** the built-in agents manifest is validated
- **THEN** the Claude Code and Codex launchers declare `initialPrompt` and no
  other launcher does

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

### Requirement: A project is opted in to its own TypeScript only from outside it

A project SHALL be opted in to its own TypeScript only by an entry for its root
in `project-typescript.json` in the TypeScript extension's configuration
directory on the Terminay Server account. The file SHALL be a JSON object of at
most 64 KiB, with one hard link, inside that directory, whose `projects` array
holds at most 256 absolute paths, each matching a project that resolves to the
same real directory. Any other file SHALL opt in no project. It SHALL be read
whenever a session starts.

#### Scenario: Listed project

- **WHEN** a session starts for a project whose root, or a symlink to it, is
  listed in `project-typescript.json`
- **THEN** the project is opted in

#### Scenario: Grant written by the project itself

- **WHEN** the configuration directory is inside the project, or
  `project-typescript.json` resolves to a file outside the configuration
  directory or has more than one hard link, or a file inside the project lists
  the project's root
- **THEN** the project is not opted in

#### Scenario: Malformed opt-in file

- **WHEN** `project-typescript.json` is not JSON, is not an object with a
  `projects` array, exceeds 64 KiB or 256 entries, or has any entry that is not an
  absolute path string
- **THEN** no project is opted in and every session uses the bundled TypeScript

#### Scenario: Opt-in revoked

- **WHEN** a project's entry is removed and a new session starts for it
- **THEN** that session uses the bundled TypeScript; a session already running
  keeps its TypeScript until it ends

### Requirement: An opted-in project's TypeScript is valid and inside the project

For an opted-in project the extension SHALL use
`node_modules/typescript/lib/tsserver.js` only when its real path is a regular
file named `tsserver.js` inside the project's real root and the `package.json`
two directories above it is a regular file inside that root with a valid version
of at most 64 characters. Otherwise it SHALL use the bundled TypeScript. It SHALL
pass the checked real path to `typescript-language-server`.

#### Scenario: Opted-in project with its own TypeScript

- **WHEN** a session starts for an opted-in project whose TypeScript passes these
  checks
- **THEN** `typescript-language-server` runs against the project's TypeScript and
  the session reports that it used the project's TypeScript

#### Scenario: Opted-in project whose TypeScript leaves the project root

- **WHEN** an opted-in project's `node_modules/typescript` or `tsserver.js`
  resolves through a symlink to a path outside the project's real root
- **THEN** the bundled TypeScript is used and the session reports it

#### Scenario: Opted-in project with an unusable TypeScript

- **WHEN** an opted-in project has no TypeScript, a `tsserver.js` that is a
  directory or resolves to a file with another name, or a missing or invalid
  `package.json` version
- **THEN** the bundled TypeScript is used and the session reports it

### Requirement: The TypeScript language server never looks for a TypeScript itself

The extension SHALL hand `typescript-language-server` only a `tsserver.js` path
it has already checked to be valid, so the language server never falls back to
searching the project for a TypeScript. If the bundled TypeScript is missing or
invalid the launch SHALL fail instead. The extension SHALL disable automatic
type acquisition, so opening a file never runs `npm` for the project, and SHALL
start no language server for a project whose real root contains its install.

#### Scenario: Bundled TypeScript is broken

- **WHEN** the bundled `tsserver.js` or its `package.json` version is missing
- **THEN** the launch fails and no TypeScript from the project is used

#### Scenario: Project that contains the extension's install

- **WHEN** a session is requested for a project whose real root is, or contains,
  the TypeScript extension's installed package
- **THEN** no language server starts for that project, because the bundled
  `tsserver` would resolve `tsconfig` plugins from the project's `node_modules`

#### Scenario: Opening a JavaScript file

- **WHEN** a session starts for any project
- **THEN** the launch asks `typescript-language-server` to disable automatic type
  acquisition
