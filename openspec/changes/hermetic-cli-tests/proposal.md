## Why

On any machine that has Terminay Server installed (system or user), running the
CLI test suite produces 10 false failures. The tests relocate their install
prefix and home into a temporary directory, but the system-scope lookup is still
rooted at `/`, so it reads the host's real `/opt/terminay/install.json`. A
test that expects "nothing is installed" instead finds the real installation and
fails; a test with a fake user install instead sees a system install too and
fails with "both a system-wide and a user install exist here". Any developer or
CI host with Terminay installed is affected, and the failures are unrelated to
the code under test.

## What Changes

- When locating an installed server, the CLI resolves the system-scope layout
  under a **relocatable root**, `TERMINAY_SYSTEM_ROOT`, when that value is an
  absolute path and the effective user is not root; it resolves under `/`
  otherwise. The prefix, its versions directory and current link, its units, its
  environment file, its install record, and its default data root are read from
  under that root. This is the environment form of the `systemRoot` parameter
  the code already threads for the upgrade check and install paths.
- `resolveForeground` honours a system root (currently it accepts the option
  through `ResolveContextOptions` but ignores it), and the root is resolved
  consistently with `resolveContext`: an explicit root the caller supplies wins,
  then the environment, then `/`. An empty or relative environment value is
  treated as unset.
- The override is **ignored when the user the command runs as is root** (by real
  or effective uid), so a root process that inherits the variable (through
  `sudo -E`, an `env_keep` entry, a root shell, or a CI container) cannot be
  steered at a tree someone else can write.
- A command that **changes a service's state** — `start`, `stop`, `upgrade`,
  `uninstall`, `reset-identity` — **refuses a root relocated by the
  environment**, because it would read the relocated installation's record and
  drive the machine's real unit at the same time. Read-only locating still works,
  and `daemon install` is unaffected: it resolves its own layout and never
  consults the override.
- The CLI test harnesses set `TERMINAY_SYSTEM_ROOT` to a temporary root, so
  every in-process and spawned-binary test is isolated from the host's real
  install. A regression test covers the resolver's precedence — an explicit root
  over the environment, an absolute value over an empty or relative one, and a
  non-root caller over root — using a temp root and an injected uid, so it holds
  on a host with or without a real install.

## Capabilities

### New Capabilities

<!-- None. -->

### Modified Capabilities

- `daemon-cli`: the "Install layout" requirement gains a relocatable
  system-scope root for locating an installed server, honoured through
  `TERMINAY_SYSTEM_ROOT` when it is absolute and the effective user is not root,
  and `/` otherwise.

## Impact

- `apps/terminay-cli/src/context.ts` — a small resolver used by `resolveContext`
  and `resolveForeground`; `resolveForeground` gains the option it advertised
  and ignored.
- `apps/terminay-cli/src/layout.ts` — the comment claiming the binary never
  supplies a system root is corrected.
- `apps/terminay-cli/test/foreground.test.mjs` and
  `apps/terminay-cli/test/commands.test.mjs` — test harnesses and direct calls
  isolate the system root; a regression test covers the resolver.
- `apps/terminay-cli/README.md` — the variable is documented for operators.
- No change to the installed layout, the archive format, or any command's
  arguments. The override is inert unless an operator or a test sets it.
