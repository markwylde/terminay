## Context

The CLI locates an installation by resolving a layout for a scope: user scope
under the home directory (`~/.local/share/terminay`), system scope under a root
that defaults to `/` and yields `/opt/terminay`, `/etc/terminay`, and
`/var/lib/terminay`. `installLayout(scope, home, systemRoot)` already takes that
root as a parameter, described as a test relocation, and the upgrade check and
install paths thread it (`CheckDependencies.systemRoot`, install's
`dependencies.systemRoot`).

Two call sites do not. `resolveForeground` calls `installLayout(scope, home)`
and never reads `options.systemRoot` even though `ResolveContextOptions`
declares it, and every direct `resolveContext({ options, home })` call in the
tests omits the root. A test whose `home` is a temporary directory therefore
still reads the host's real `/opt/terminay/install.json`. On a host with
Terminay installed, 10 tests fail: tests that expect nothing installed find the
real record, and tests that set up a fake user install see a second,
system-scope install and fail as ambiguous. The two CLI-binary tests spawn
`dist/cli.js` as a child process, so they cannot be fixed by passing a
parameter at all.

The root decides what the CLI reads — an install record, a unit path, a bundled
runtime — and the record names a run-as account the CLI may drop to. That makes
the root a boundary worth naming, not just a test hook.

## Goals / Non-Goals

**Goals:**

- The CLI test suite passes on any host, installed or not, when it is not run
  as root, because it never reads an installation outside its temporary
  directories.
- The relocatable system root has one home and is honoured by every resolution
  path, including a spawned CLI, without giving a root process a tree it does
  not control.
- `resolveForeground` honours the `systemRoot` option it advertises.

**Non-Goals:**

- Changing where an installation actually lives, the archive layout, any
  command's arguments, or the install path. A system-scope install needs root,
  where the override does not apply, so installing still writes under `/`.
- Making a relocated root confer any privilege.

## Decisions

**Decision 1 — Relocate the system root through `TERMINAY_SYSTEM_ROOT`, for
locating a server only.**

When locating an installed server, the system-scope root is read from
`TERMINAY_SYSTEM_ROOT` when the caller supplies no root, falling back to `/`.
Environment was chosen over a CLI flag or threading the parameter only: the
failing tests include two that execute the real binary in a child process, and
only the environment crosses a process boundary without changing the command
line or its argument surface. It is the environment form of the `systemRoot`
parameter the code already carries. It changes only what an existing install is
read from, never what an install writes: the variable does not reach
`runInstall`, and in any case a root process ignores it (Decision 3).

Alternatives rejected: a hidden `--system-root` flag (a new user-visible
argument, and the child tests do not pass arguments today); reading the variable
inside `installLayout` (couples a pure layout function to `process.env`, hides
the dependency, and would also relocate install); writing the tests around
`/opt` only (impossible unprivileged, and it would leave the spawned-binary
tests non-hermetic).

**Decision 2 — Resolve one value, in one testable place.**

A single resolver decides the root: an explicit `systemRoot` wins, then
`TERMINAY_SYSTEM_ROOT`, then `/`. The environment value is honoured only when it
is an absolute path; an empty or relative value is treated as unset, so a
mis-set variable can never silently root the layout at the current directory.
`resolveContext` and `resolveForeground` both call the resolver and pass its
result to `installLayout`; `resolveForeground` also gains the parameter it
currently ignores. The resolver takes the effective uid as an argument, so its
precedence and its root behaviour are testable without running the suite as
root.

**Decision 3 — A root process ignores the override.**

The variable decides which record, unit path, and bundled runtime the CLI
consults. The risk is a confused deputy: a root process that inherits the
variable (`sudo -E`, an `env_keep` entry, a root shell, a CI container) and is
pointed at a tree someone else can write could name a run-as account and a
`current/bin/node` that `sendAsUser` then executes, or uninstall a `dataRoot`
and prefix of the attacker's choosing. Ignoring the environment override when
the command runs as root — by real or effective uid — removes that case: root
always reads `/`. Real uid is the boundary the approval-socket drop uses
(`needsDrop = getuid() === 0 && runAs !== 'root'`), and effective uid 0 is
treated as root too, since a process that is root in effect can do root's work;
either being 0 means the override is ignored, so the two checks can never
disagree in the direction that matters. A non-root operator who sets the
variable gains nothing, because that drop never happens for them. The explicit
`systemRoot` option stays honoured for every uid, because only in-process
callers (tests) supply it and it is not inheritable. This is deliberately
narrower than the trust extended to `TERMINAY_DATA_ROOT`, which applies only to
the foreground server when nothing is installed.

**Decision 4 — Tests set the environment; both the resolver and a call site are
tested.**

Each CLI test harness sets `TERMINAY_SYSTEM_ROOT` to a temporary root in the
environment it already threads into both in-process calls and spawned binaries.
Direct calls that pass no environment name the root explicitly. The regression
test exercises the resolver directly — explicit over environment, absolute over
empty or relative, non-root over root, using an injected uid — and a resolve
with an explicit populated root against one with an explicit empty root. None of
it touches `/`, so it passes on a host with or without a real install.

A unit test of the resolver cannot see a call site that ignores it, so a resolve
test also sets `TERMINAY_SYSTEM_ROOT` and asserts that `resolveContext` returns
the relocated system install and that `resolveForeground` finds a foreground
server when the relocated root holds none. That test is skipped when the suite
runs as root, which ignores the variable by design; on an installed host it is
what fails if a resolve stops honouring the environment. CI runs the suite as
root in a container with no install, so the explicit-option and resolver tests
hold there and the environment test reports skipped.

**Decision 5 — State-changing commands refuse a relocated root.**

A command that changes a service's state reads the relocated record's `dataRoot`
and prefix but still drives the machine's real unit through `systemctl`: an
`uninstall` would stop and disable the real service and then delete the
relocated files, and `reset-identity` would rotate the relocated identity but
restart the real service. Refusing `start`, `stop`, `upgrade`, `uninstall`, and
`reset-identity` when the environment relocated the root keeps the override to
locating and reading, which is all the tests need. Read-only commands (`status`,
`doctor`, `upgrade --check`) still inspect the relocated install, and an explicit
root a caller supplies is not refused because it is not the environment's doing.
The alternative — documenting the two-install behaviour — was rejected: a
footgun an operator can trigger is worth a refusal, not a paragraph.

## Risks / Trade-offs

- [An operator sets `TERMINAY_SYSTEM_ROOT` and a command acts on two installs] →
  State-changing commands refuse a relocated root (Decision 5), so the variable
  can only be used for read-only locating.
- [A root test container relies on the environment override and instead ignores
  it] → CI containers have no install, so resolving `/` finds nothing and the
  foreground tests pass; the resolver test asserts the ignore-root behaviour
  with an injected uid rather than needing to be root.
- [The environment seam is forgotten by a future test] → The harness sets it
  once per file, so new tests inherit it; an env-based resolve test fails if a
  resolve stops honouring the variable, on a host with a real install where a
  forgotten seam is visible. A unit test of the resolver cannot catch a call
  site that ignores it.

## Migration Plan

None. The default is `/`, so unset behaviour is unchanged and no installation
moves. Rollback is deleting the resolver change and the harness lines.

## Open Questions

None.
