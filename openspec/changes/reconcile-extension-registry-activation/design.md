## Context

A successful installer mutation returns the committed server-owned extension
registry snapshot. The command uses that snapshot to build its result, notify
clients, and audit the mutation. `extensions.remove` can delete a custom
extension or restore the bundled slot of an overridden built-in. The live host
lifecycle follows the outcome of that mutation.

## Goals

- Complete uninstall with host teardown and a current extension list.
- Preserve the user's enablement choice across slot changes.
- Preserve enabled activation and failure reporting.

## Decisions

- Inspect the snapshot after removal commits. For an absent record, await
  host stop before the command publishes the revision and returns the
  committed list. Host stop accepts an already stopped or absent host and
  force-terminates a child that fails to deactivate. A genuine host manager
  rejection propagates as a shutdown error. The committed removal stands.
- Gate the shared activation path on an enabled record in the committed
  snapshot. A successful disabled slot change sets the registry state to
  disabled and clears the prior runtime failure in the same commit. Update
  already builds a fresh record. Apply the same cleanup when rollback or
  override removal copies the previous record. The command publishes the
  committed revision. Disable already owns host shutdown.
- Keep installer validation and probes in place for disabled slot changes
  and let their errors propagate before the commit. The existing installer
  rules still defer selection of an update and block rollback while a slot
  is in active use.
- For an enabled override removal, the live activation path stops the old
  host and starts the bundled slot. A genuine activation failure goes
  through the existing failure recorder with the bundled slot still
  selected.

## Verification

Exercise the mutation handlers through the real installer and host manager.
Verify uninstall with an already stopped host and with a lingering host,
including commit order and the change event. Inject a host stop rejection
to check error propagation. Seed a prior failure for each disabled slot
change and check both the command result and a fresh list. Verify enabled
override replacement and genuine live activation failure. Exercise a
disabled update whose candidate fails its probe, plus the existing installer
test for deferred slot selection with active uses.

## Migration Plan

The existing registry format and protocol carry all required state.
