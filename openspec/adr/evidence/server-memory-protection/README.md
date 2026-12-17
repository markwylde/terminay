# Server memory protection: which groups need `memory.low`

Evidence for [ADR-0218](../../0218-the-servers-memory-is-protected-by-a-grant-at-every-level-above-it.md). Linux 6.12.118, cgroup v2 with `memory_recursiveprot`, 2026-12-17.

[`pressure.sh`](./pressure.sh) builds the host's group tree inside a container whose 400 MiB limit stands in for the host's memory. It reads 100 MiB of files as the server, then has a sibling service read 900 MiB three times, and reports how much of the server's file memory is left.

```sh
for where in none leaf leaf+unit leaf+unit+slice; do
  docker run --rm --privileged --cgroupns=private --memory=400m --memory-swap=400m --cpus=2 \
    -v "$PWD/pressure.sh:/proof.sh:ro" -v /data ubuntu:24.04 bash /proof.sh "$where"
done
```

```
none: server file memory 99 MiB -> 15 MiB after sibling pressure
leaf: server file memory 100 MiB -> 15 MiB after sibling pressure
leaf+unit: server file memory 100 MiB -> 15 MiB after sibling pressure
leaf+unit+slice: server file memory 100 MiB -> 100 MiB after sibling pressure
```

## The reporter's host before the change

A 12-CPU, 24 GiB virtual machine without swap, running the server under ADR-0194:

- `memory.low` and `memory.min` were 0 in `system.slice`, the service, `server/` and `holders/`.
- `server/memory.stat` counted 90,409,262 `workingset_refault_file`: file pages evicted and then needed again.
- `holders/` held 59 processes, of which one was a session holder.
- The only disk used the `none` scheduler and `blk-iocost` was not configured, so IO weights have no effect there.

## systemd applies the grants without a reboot

In a throwaway Debian 12 container with systemd 252 as PID 1 and a service unit with `Delegate=cpu memory pids`, the two drop-ins were written while the service ran, then removed:

```
before: unit low 0 slice low 0 controllers: cpu memory pids
after reload: unit low 1610612736 slice low 1610612736
after restart: unit low 1610612736 slice low 1610612736 controllers: cpu io memory pids
removed: unit low 0 slice low 0
```

`daemon-reload` is enough for `MemoryLow=` on both levels, including the live `system.slice`. `Delegate=io` is merged into the unit's list and takes effect when the service next starts.

## The built server and CLI, before and after

[`systemd-proof.sh`](./systemd-proof.sh) runs this change's server under systemd 257 in a container limited to 1000 MiB. It plants a stray and a second holder in `holders/`, runs `terminay daemon host-setup` from the built CLI and restarts the service. Both halves run the new server; only the drop-ins differ. The server had a real session holder with a live terminal throughout.

```
### systemd 257 (257.13-1~deb13u1); a unit and a server without the grants
[terminay-server] resource isolation {"active":true,"group":"/sys/fs/cgroup/system.slice/terminay-server.service","controllers":["cpu","memory","pids"],"adopted":0,"strays":0,"workloadMemoryHigh":2181038080,"memoryProtection":"not granted","resetScore":true}
server group uses 303 MiB, memory.low 260 MiB
container peaked at 1000 of 1000 MiB
server file memory 159 -> 7 MiB after another service read 1.5 GiB three times
### a holder look-alike and a stray in holders/, then host setup and a restart
before: holder /holders stray /holders
Reserved memory and disk priority for the server, so it keeps responding when the host is busy.
systemd still to reload: no  no 
after: holder /holders score -500, stray /workload/strays score 0
[terminay-server] resource isolation {"active":true,"group":"/sys/fs/cgroup/system.slice/terminay-server.service","controllers":["cpu","memory","pids"],"adopted":0,"strays":1,"workloadMemoryHigh":2181038080,"memoryProtection":"granted","resetScore":true}
memory.low: slice 408944640 service 408944640 server 272629760 holders 136314880 workload 0
io.weight: slice default 100 service default 1000 server default 1000 holders default 1000 workload default 100
server group uses 276 MiB, memory.low 260 MiB
container peaked at 1000 of 1000 MiB
server file memory 101 -> 101 MiB after another service read 1.5 GiB three times
```

The container's own limit has to be what runs short, which is why the script prints its peak. In a larger container on a host that was itself short of memory, the host reclaimed the server's pages whatever was granted inside, because the container's own group had no protection. Protection must reach all the way up.
