## Why

A server upgrade that fails after the old server has been stopped can leave the machine with no server at all. `daemon upgrade` stops the service, then switches `current`, rewrites and reloads the unit, and starts the new release. If any step before the start throws (a full disk, a refused `daemon-reload`, a failed symlink swap), the run ends as "the upgrade stopped part-way" with the service stopped and `current` possibly pointing at a release that never ran. A helper-triggered upgrade has nobody watching, so the server stays down. Issue #1074.

The `daemon-cli` contract already says a failed upgrade switches `current` back and starts the previous version. Today only a failed start or an unusable server reaches that rollback; a step that throws between the stop and the start does not.

## What Changes

- A failure between the stop and the start of the upgraded unit rolls back: the unit as it stood before the switch is put back, `current` is switched back, and the previous version is started and waited on.
- The run records `rolled-back` with the attempted and restored versions and a reason naming the failed step, without raw error text, so the server that asked for the upgrade learns how it ended (ADR-0125) and no path or account reaches its clients.
- The unit is written atomically, so a full disk cannot leave a truncated unit behind.
- The previous version is never started while the service manager may still hold the new release's unit (ADR-0116); then the run ends `failed` with the service stopped.
- The command still exits non-zero. Steps after readiness, the warning-only host setup, and the usability check keep their current behaviour.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli`: adds "Rollback after the unit is stopped" and "Rollback never starts the previous version under the new unit", which state what "Upgrade and rollback" requires of failures between the stop and the start.

## Impact

- `apps/terminay-cli/src/commands/upgrade.ts`: the stop-to-start sequence and one rollback routine shared with the readiness failure.
- `apps/terminay-cli/test/commands.test.mjs`: tests that fail the reload, the switch, and the unit restore after the stop.
- `openspec/specs/daemon-cli/spec.md`: synced with the delta so `@covers` tags resolve.
- Installed servers run their own release's upgrader (ADR-0062), so the fix reaches a machine from the first upgrade run by a release that carries it.
