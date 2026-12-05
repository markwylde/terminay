## Why

If Terminay starts before the user runs `gh auth login`, the GitHub extension
never sees that login: pull request and CI status stay missing, Settings >
Extensions > GitHub keeps saying no account was found, and **Check again**
changes nothing, until Terminay restarts (#755). The same happens once `gh` has
rewritten `hosts.yml`: a later re-login, logout or account switch is ignored.

The cause is in `extensions/github/src/ghConfig.ts`. A failed read of
`hosts.yml` (the file does not exist yet) is cached as an empty map for the life
of the extension. The watch that would notice the file is armed only after a
successful read, so it is never armed. And when the watch does fire after `gh`
replaces the file atomically (write a sibling, rename it over), the watcher stays
bound to the replaced file and is never reset, so every later change is missed.
`terminay-gitea` had the same fault and fixed it (`gitea-tea-login-recheck`);
this change gives `terminay-github` the same behaviour.

## What Changes

- A failed read of `hosts.yml` is not remembered. The next credential or account
  lookup, including the one **Check again** triggers and the status refresh when
  a project becomes active, reads the file again.
- The parsed `hosts.yml` is cached only while a live file watch guards it, and
  the watch is set up before the file is read. A change, replacement or watch
  error drops the cache and the watch, so later edits, deletions, re-creations
  and renames are all picked up.
- A change to `hosts.yml` lifts a 401 rejection of a `hosts.yml` or keychain
  token and lets `gh auth token` run once more, as ADR-0063 already allows.
- The GitHub forge source remembers who a token belongs to per token, not per
  origin, so after an account switch it lists the new login and organisations.
- A regression test runs the credential store against the real file system:
  a login made after startup, and `hosts.yml` replaced atomically twice.
- No change to the credential order, sign-in, the Settings UI, refresh floors or
  the spawn bounds.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `built-in-extensions`: "GitHub credentials come from the environment, gh, or
  sign-in" gains the rule that a `gh` login created, changed, replaced or
  removed while the extension runs is followed without restarting it.

## Impact

- `extensions/github/src/ghConfig.ts` (`createCliTokenStore` load and watch).
- `extensions/github/src/index.ts` (the `hosts.yml` watch adapter's error path).
- `extensions/github/src/forge.ts` (viewer cache keyed by token).
- `extensions/github/test/` (real-file-system regression test; unit tests for
  the uncached failed read, watch failure, watch error, rejection lifted by a
  change, and the viewer cache after an account switch).
- No protocol, API, UI or dependency change.
