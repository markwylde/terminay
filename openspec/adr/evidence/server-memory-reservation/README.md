# Server memory reservation: `memory.low` against `memory.min`

Evidence for [ADR-0223](../../0223-the-servers-memory-is-reserved-not-preferred.md). Linux 6.12.118, cgroup v2 with `memory_recursiveprot`, 2026-12-19.

## The live host, with ADR-0218 in force

A 12-CPU, 24 GiB virtual machine without swap, with about 7 GiB of `tmpfs`. The startup log reported `"memoryProtection":"granted"`, and `memory.low` was set at all three levels. The server writes a log line at least every 10 seconds while a client is connected; the gaps show when it did not run.

| | 12:36 to 12:55 | 13:05 to 13:11 |
| --- | --- | --- |
| Gaps over 12 s | 16 | 6 |
| Longest gap | 149 s | 79 s |

- `server/memory.events` counted 80,857,145 `low` events, all since the limit was first set the day before, and 85,245,945 after the second outage. Each is the kernel reclaiming from the group while it was below its `memory.low`.
- `server/` used 870 MiB against a limit of 1 GiB, and had peaked at 1302 MiB.
- At the 12:50:33 out-of-memory kill the host had 22 GiB of anonymous and `tmpfs` memory and about 1 MiB of reclaimable file pages.
- Across the second outage the server stalled 110 s on memory and 96 s on disk. Most of the wait was for evicted pages to be read back.

## Memory that cannot be evicted

ADR-0218's measurement pressed the server with file reads, which the kernel can always evict, so `memory.low` was never breached. [`pressure.sh`](./pressure.sh) adds a process whose anonymous memory grows to 340 MiB of a 400 MiB container without swap.

```sh
for mode in low min low min; do
  docker run --rm --privileged --cgroupns=private --memory=400m --memory-swap=400m --cpus=2 \
    -v "$PWD/pressure.sh:/proof.sh:ro" -v /data ubuntu:24.04 bash /proof.sh "$mode"
done
```

```
memory.low: server file memory 100 -> 53 MiB; refaulted pages 758287; worst pass 165 ms of 51; breaches 11571; workload hog alive; OOM kills in server 0, workload 0
memory.min: server file memory 100 -> 100 MiB; refaulted pages 0; worst pass 61 ms of 61; breaches 0; workload hog killed; OOM kills in server 0, workload 1
memory.low: server file memory 100 -> 53 MiB; refaulted pages 736128; worst pass 154 ms of 51; breaches 11140; workload hog alive; OOM kills in server 0, workload 0
memory.min: server file memory 100 -> 100 MiB; refaulted pages 0; worst pass 64 ms of 62; breaches 0; workload hog killed; OOM kills in server 0, workload 1
```

## A Node.js event loop

[`event-loop.sh`](./event-loop.sh) runs [`event-loop.mjs`](./event-loop.mjs), a 50 ms timer that allocates and reads, as the server, against a 300 MiB hog and four readers.

| Run | Longest stall | Server refaults |
| --- | --- | --- |
| no load | 13 ms, 23 ms | 0, 6,794 |
| `memory.low` | 481 ms, 677 ms | 41,285, 57,634 |
| `memory.min` | 175 ms, 106 ms | 5,663, 98 |

A third no-load run is left out: the host itself ran out of memory during it and it timed out. That was the second outage above. An earlier series, in which a no-load run stalled for 4.6 s, is left out for the same reason. The other runs shared the host with other work, so the figures are indicative.

These runs do not reproduce a freeze of minutes. They show that the cause seen on the host, eviction past `memory.low`, stops under `memory.min`.
