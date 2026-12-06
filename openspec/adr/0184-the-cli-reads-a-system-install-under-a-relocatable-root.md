# ADR-0184: The CLI reads a system install under a relocatable root

Status: accepted
Date: 2026-12-06

## Context

The Terminay CLI locates an installation by resolving a layout for a scope. A
user-scope installation lives under the invoking account's home, and a
system-scope installation lives under a root that has always been the literal
`/`: `/opt/terminay` for the prefix, `/etc/terminay` for the environment file,
and `/var/lib/terminay` for the data root. The resolution code already carries a
`systemRoot` parameter so a test can relocate that root, and the upgrade-check
and install paths thread it.

Two things were wrong with treating the root as a fixed `/`. `resolveForeground`
ignored the parameter entirely, and every other resolution call in the tests
omitted it. A test that relocated its home into a temporary directory still read
the host's real `/opt/terminay/install.json`, so any host with Terminay
installed ran its CLI suite against a second, real installation. Ten tests failed
on such a host: those expecting no install found one, and those that set up a
fake user install were refused as ambiguous. Two of the failing tests execute the
real binary as a child process, which no in-process parameter can reach.

The root decides what the CLI reads — an install record, a unit path, a bundled
runtime — and the record names a run-as account the CLI may drop to, and a
`dataRoot` an uninstall would remove. That makes the root a boundary worth
naming, not just a test hook.

## Decision

When locating an installed server, the system-scope root is resolved from an
explicit `systemRoot` option, then from the `TERMINAY_SYSTEM_ROOT` environment
variable, then `/`. When set, the CLI resolves the system prefix, its versions
directory and current link, its units, its environment file, its install record,
and its default data root under that directory instead of `/`.
`resolveContext` and `resolveForeground` both honour it; `resolveForeground`
gains the `systemRoot` option it previously advertised and ignored. The variable
is inert unless set, so an ordinary installation is located exactly as before.
The override changes only what an existing installation is read from; it is not
part of the install path, and a system-scope install still needs root.

The environment value is honoured only when it is an absolute path; an empty or
relative value is treated as unset, so a mis-set variable cannot silently root
the layout at the current directory. A command that changes a service's state —
`start`, `stop`, `upgrade`, `uninstall`, `reset-identity` — refuses a root the
environment relocated and names the variable, because it would read the
relocated record but drive the machine's real unit. Read-only commands still
inspect the relocated install. A process running as root, by real or effective
uid, ignores the environment override entirely and always resolves `/`. That
closes the confused-deputy case: a root process that inherits the variable
(`sudo -E`, an `env_keep` entry, a root shell, a CI container) cannot be pointed
at a tree someone else can write, where it would execute that tree's
`current/bin/node` as the run-as account, or uninstall the `dataRoot` that tree
names. Real uid is the boundary the approval-socket drop uses
(`getuid() === 0 && runAs !== 'root'`), and effective uid 0 is treated as root
too, so the two checks cannot disagree in the direction that matters. A non-root
operator who sets the variable gains no privilege, because that drop never
happens for them. The explicit option stays honoured for every uid, because only
in-process callers supply it and it is not inheritable.

Tests set `TERMINAY_SYSTEM_ROOT` in the environment they thread into both
in-process calls and spawned binaries, which is why the environment is the
vehicle rather than a parameter or a flag: only the environment crosses a
process boundary unchanged. Every other caller that needs a specific root keeps
passing `systemRoot` explicitly, and that value still wins.

## Consequences

- The CLI test suite passes on any host, installed or not, when it is not run as
  root, because a non-root resolution never leaves the temporary directories the
  tests create.
- The spawned-binary tests are hermetic from the environment alone, with no new
  argument surface and no change to any command's line.
- A root process in CI resolves `/`; with no install there, the foreground tests
  pass, and the resolver's ignore-root rule is asserted with an injected uid
  rather than by running as root.
- A new environment variable is part of the CLI's observable behaviour. The
  default `/` keeps it inert unless set. `status` and `doctor` report the
  resolved scope, not the root, so a deliberately relocated root is the
  operator's own doing.
- The override is a relocation of what is read, not of what is managed: a
  command that changes a service's state refuses a relocated root instead of
  reading one installation and driving the machine's real unit.
- A future resolution path that forgets the resolver reads the real root and
  leaves the suite non-hermetic again. An env-based resolve test catches that on
  a host with a real install, where a forgotten seam is visible; a unit test of
  the resolver cannot, because it cannot see a missing call site.
