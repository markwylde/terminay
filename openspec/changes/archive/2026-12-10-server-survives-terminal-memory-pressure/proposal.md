## Why

When the machine running a standalone server runs short of memory, every open client sees "Trying to reach the server…". Bot chats report "The server stopped while session … was running", and some agents and terminals cannot be recovered. Running several agents that each run a test suite is enough to cause it.

On 2026-12-10 the server on a 12-CPU, 23 GiB, swapless host went down four times in 45 minutes (20:50, 21:21, 21:24, 21:37). Each time the kernel's OOM killer picked a small Chrome (~30 MB) that an agent's test had started from a Terminay terminal. That Chrome lived in `terminay-server.service`'s control group, so systemd's default `OOMPolicy=stop` stopped the whole unit. The server was SIGKILLed after the stop timeout, and processes left behind by `KillMode=process` were orphaned. The server never ran out of memory itself. It was taken down because one terminal child was killed.

The terminals are the only reason the server exists, yet they share its fate and its priority. Nothing in the unit or the server separates the server from the work it hosts.

## What Changes

- The generated systemd unit sets `OOMPolicy=continue`. When the kernel kills a process started from a terminal, the kill is logged and the service keeps running.
- In system scope the unit gives the server `OOMScoreAdjust=-500`, so the server and its session holders are unlikely OOM victims. Everything else is set back to 0, whether or not the control group is delegated: terminal shells and everything they start, the extension host (with its language servers and agent programs), the server desktop, and the AI CLI provider.
- The unit delegates its control group (`Delegate=cpu memory pids`, `DelegateSubgroup=server`) and raises `CPUWeight`. The server builds its own layout at startup:
  - `server/` for the server and `holders/` for session holders, at CPU weight 1000.
  - `workload/` at weight 100 with a `memory.high` throttle, holding `sessions/<id>` (one per terminal), `extensions` and `desktop`.
  - `adopted/` for processes found in the top-level group.
- A terminal's shell joins its session's group and drops the inherited protection before it executes, so nothing it starts escapes either.
- A holder outside `holders/` takes no new terminals; it is drained.
- Without delegation (systemd before 254, containers, the desktop app, macOS, Windows), the server keeps today's layout, still applies the score resets, and logs once that isolation is inactive.
- Units are repaired:
  - `daemon upgrade` adds missing directives and keeps any value an operator set, including when nothing new is installed.
  - A new server whose unit lacks them asks the upgrade helper to repair it, because the first upgrade is run by the older CLI. This is the same route the private-`/tmp` repair uses.
- `TERMINAY_SESSIONS_MEMORY_HIGH` configures the workload throttle.
- The operator runbook gains a section on memory pressure: swap or zram, keeping systemd-oomd off this unit, and how to check the layout.
- Development hygiene:
  - `npm run test:e2e` caps its container's memory and CPU, and marks the container as a preferred OOM victim.
  - Test scripts that start servers outside the shared fixture now clean up the server's whole process group, and its holder.

## Capabilities

### New Capabilities
- `server-resource-isolation`: how a standalone server under systemd keeps itself and its session holders running and responsive while the processes in its terminals use more memory or CPU than the machine has. Covers the control-group layout, OOM score placement, CPU weights, the terminal memory throttle, behavior without delegation, and adopting leftover processes.

### Modified Capabilities
- `daemon-cli`: the generated unit, and the repair applied on install and upgrade, carry the OOM policy, OOM score adjustment, CPU weight, and control-group delegation directives.

## Impact

- `apps/terminay-cli/src/unit.ts`: rendering and the repair helper. `commands/upgrade.ts`: the repair, the in-place repair gate, and rollback. Tests in `apps/terminay-cli/test/`.
- `packages/server-core/src/`:
  - A new `serviceCgroup` module.
  - Session holder spawn, close, process start and health (`sessionHolder/`).
  - The in-process PTY path (`terminalService/nodePty.ts`).
  - The extension child, the server-desktop holder entry, and the AI CLI provider.
- `apps/terminay-server/src/`:
  - `cli.ts`: prepares the layout and reports it.
  - `unitRepair.ts`: requests the isolation repair.
  - `cliOptions.ts`: the new variable in `--help`.
- `docs/operations/standalone-server.md`: the reference unit, the configuration table, and the new runbook section. `openspec/adr/README.md`: the index.
- `scripts/run-e2e-container.sh` and the non-fixture server test scripts.
- No protocol, client, or UI change. Electron's local mode and non-Linux platforms behave exactly as before.
