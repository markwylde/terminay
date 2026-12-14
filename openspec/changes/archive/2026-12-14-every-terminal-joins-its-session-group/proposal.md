## Why

A heavy workload on a standalone server still makes Terminay stop responding (#1224). ADR-0194 was meant to stop this by keeping terminals in a low-weight `workload/` group below the server. It has never worked for a real terminal (#1225). On a live delegated server, every shell and everything it starts (agents, browsers, dev servers) sits in `holders/` at CPU weight 1000, the same weight as the server. `workload/sessions/` stays empty, so neither the CPU weighting nor the `memory.high` throttle applies.

The cause is a name check. The terminal service names sessions `<server id>:session:<n>`, such as `fierce-maple:session:12`. The check that decides whether a session gets a group allows no `:`, so it rejects every real session id. The wrapper still runs and resets the out-of-memory score, but it joins no group. The tests used colon-free ids such as `s-1` and `alpha-session`, so they passed.

## What Changes

- A session's group is named with any id the session holder accepts. The holder's id check becomes the only definition of a valid session id. The kernel accepts `:` in a group name, and the holder's grammar already rules out `/`, a leading dot and empty names. Names of kernel control files are still refused.
- The startup sweep recognises the same names, so empty groups of ended sessions with real ids are removed.
- A test drives placement with server-format ids and asserts the group, its release and the sweep.
- The spec's "A terminal's process tree is born in its own group" requirement gains a scenario for the id format the server issues.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-resource-isolation`: "A terminal's process tree is born in its own group" applies to every session id the server issues.

## Impact

- `packages/server-core/src/serviceCgroup/index.ts`, `packages/server-core/test/service-cgroup.test.mjs`.
- Terminals opened after the upgrade run in `workload/sessions/<session id>` at weight 100 and under the workload throttle. Shells that are already running stay where they are until they are reopened.
- Test runs from an agent terminal no longer find the live delegation. A test holder started from a terminal in `holders/` used to detect the live service group and create groups in it, such as `alpha-session` and `s3`. From a terminal in `workload/sessions/`, detection is inactive.
