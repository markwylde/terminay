## Context

ADR-0194 gives the server a delegated control group: `server/` and `holders/` at CPU weight 1000, `workload/` at 100 with `memory.high`. `prepareServiceCgroups()` lays it out at each start. Strays in the service's top-level group go to `adopted/`, but nothing looks inside `holders/`.

`memory.low` is hierarchical. The kernel limits a group's effective protection to its share of its parent's, down from the root's direct children. Measured in a bounded container, with a 400 MiB limit standing in for the host and a sibling service reading 900 MiB ([evidence](../../../adr/evidence/server-memory-protection/README.md)):

| `memory.low` set on | server's file memory, before → after |
| --- | --- |
| nothing | 99 → 15 MiB |
| `server/` | 100 → 15 MiB |
| `server/` and the service | 100 → 15 MiB |
| `server/`, the service and `system.slice` | 100 → 100 MiB |

So the server cannot protect itself by writing in its own subtree. Root has to grant it at two levels.

## Goals / Non-Goals

**Goals:** nothing but session holders runs at the holders' priority after a start; the server and holders keep their working memory under host-wide pressure; existing installs get this without an operator's action.

**Non-Goals:** moving processes out of `adopted/`, which already runs at the workload's weight; protecting user-scope installs host-wide, which needs root; limiting containers, which run under their own daemon; a hard guarantee (`memory.min`).

## Decisions

1. **A session holder is recognised by its command line**: exactly two arguments, a Node.js binary (a file whose name starts with `node`) and a file named `sessionHolderEntry.js`. That is how every release's launcher starts one. An editor with the entry open is not one. Anything else in `holders/` is a stray. A process whose command line cannot be read, or is empty, is left in place: a holder wrongly moved would lose its priority and be drained, while a stray wrongly left is today's behaviour. Rejected: holder records in the data root, because a holder that is starting or whose record is damaged would be taken for a stray.
2. **Strays go to `workload/strays/`**, not `adopted/`, so the workload's `memory.high` and weight both apply. The group is made only when there is a stray and removed at a start that finds it empty. The move repeats up to five times, as adoption does, because a process may fork meanwhile. A moved stray's out-of-memory score is reset only when it is negative: the holder's protection was never meant for it, while a positive score, as browsers give their children, is the process's own. It is reset before the move, so nothing the stray forks afterwards inherits it. Memory already charged to `holders/` stays charged there until it is freed, because cgroup v2 does not move charges.
3. **`memory.low`, not `memory.min`.** Low is best-effort: when nothing else is left to reclaim, the kernel takes protected memory rather than killing something. `memory.min` could cause the out-of-memory kills ADR-0194 exists to contain.
4. **Amounts.** `server/` gets 10% of available memory up to 1 GiB, and `holders/` 5% up to 512 MiB. "Available" is the amount the throttle already uses. A live server's whole group uses about 1 GiB. Protection covers only what a group uses, so an idle server reserves little. Percentages keep small hosts usable; caps keep large ones from reserving memory for nothing.
5. **The grant is two drop-ins**, `terminay-server.service.d/00-terminay.conf` and `system.slice.d/00-terminay.conf`, each with `MemoryLow=` equal to the sum above for the host's memory. Drop-ins, not edits to the unit, because the slice needs one anyway, they apply to old and new units alike, and removing a file undoes them. The `00-` prefix lets any operator drop-in override ours, and a setting the unit or slice file itself names is left out of ours. `Delegate=` is the exception, because systemd merges lists: ours adds `io` to a list that has `cpu`, matched as whole words, and is left out for `Delegate=no`, `Delegate=yes` or a list that has `io`. Uninstall removes only our file, and the directory if that leaves it empty. Rejected: editing the unit and asking for a repair, which costs every server a second restart; a dedicated top-level slice, which would move the service away from the group its surviving holders live in; `systemctl set-property`, whose files are harder to own and remove.
6. **The drop-ins are written where the AppArmor profile is**: at install, at every root upgrade, and by `daemon host-setup`, which a new release runs before it first starts. So an upgrade performed by an older CLI still applies them, and the start that follows already has them. The unit is read as it is on disk. Adding `Delegate=io` to one without delegation would make systemd report it as delegated and hide it from the server's repair request, so such a unit gets `io` on the upgrade after its repair. Systemd is also reloaded when it says it has not read the files, so a failed reload is retried. Nothing is written where there is no service unit. A failure is a warning, never a failed upgrade. Measured on systemd 252: `daemon-reload` alone applies `MemoryLow=` to the running service and to the live `system.slice`, a restart delegates `io`, and removing the files and reloading returns both to 0 (evidence, second section). An install whose CLI predates host setup gets the drop-ins from the upgrade after next, and the startup log says so until then.
7. **Disk weight.** The service drop-in adds `io` to a controller list that already names `cpu`, and `IOWeight=1000`. The server enables `io` for its direct children when it is offered, and writes weight 1000 to each of `io.weight` and `io.bfq.weight` that exists, since a kernel can provide both and each governs different disks. `io` is kept out of the controllers passed on below `workload/`. The kernel honours these only with the BFQ scheduler or `blk-iocost`; with `none` or `mq-deadline`, common on virtual machines, they change nothing. They cost two writes, so they are set regardless, and the runbook says when they count. A missing `io` is not logged, because that is the normal state of a user-scope install.
8. **The startup log reports `memoryProtection`** as `granted` or `not granted`, from whether its own write took, and the `memory.low` or `memory.min` of the service and each group above it; `max` counts. Otherwise a missing grant looks exactly like a working one.

## Boundaries

- Host policy stays root's. The unprivileged server still writes only inside its delegated subtree (ADR-0194 §9); it reads its ancestors and never writes them.
- The drop-ins' content is fixed apart from one number computed from the host's memory. Nothing the run-as account writes reaches them.
- `/proc/<pid>/cmdline` is controlled by the process itself, so a same-user process can pose as a holder and keep its place. It could equally write itself into `holders/`. This is priority, not a security boundary.

## Risks / Trade-offs

- `system.slice` protection is shared: whatever the Terminay service does not claim goes to other system services. It is bounded by 1.5 GiB and is best-effort.
- Protection the server and holders do not use is shared out among all of the service's groups, the workload included (`memory_recursiveprot`), within the same bound.
- A shell started by an old holder, still open in `holders/`, becomes slower under contention once moved. That is the intended priority of a terminal.
