## Why

Terminay still freezes when its host is overloaded, two days after ADR-0218 was meant to prevent it. On the reporter's host the server stopped for up to 149 seconds at a time, and clients showed "The remote server could not be reached".

ADR-0218 protects the server's memory with `memory.low`, which the kernel ignores once nothing else can be reclaimed. On a host without swap whose memory is full of anonymous pages and `tmpfs`, that is the normal shape of an overload. The kernel breached the limit 80 million times in a day and evicted the server's own code, so the server waited on the disk whatever its CPU priority. The server had also outgrown the 1 GiB the limit covered.

## What Changes

- The server's and session holders' memory is reserved with `memory.min` instead of preferred with `memory.low`, at all three levels: `system.slice`, the service, and the server's own groups.
- The server's share is capped at 2 GiB instead of 1 GiB, and each drop-in at 2.5 GiB instead of 1.5 GiB.
- The startup log reports memory protection as granted only when it is a reservation.
- When memory runs out, the kernel ends a process outside the server and holders sooner, instead of stalling the server.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `server-resource-isolation`: the setting, the server's cap, and what counts as granted.
- `daemon-cli`: what the two drop-ins set.

## Impact

- `packages/server-core/src/serviceCgroup/index.ts`, `apps/terminay-cli/src/resourceGrants.ts`, `docs/operations/standalone-server.md`.
- An existing system-scope server gets this on its next upgrade, through the host setup a release runs before it starts.
