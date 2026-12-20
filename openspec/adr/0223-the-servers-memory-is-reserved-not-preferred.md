# ADR-0223: The server's memory is reserved, not preferred

Status: accepted
Date: 2026-12-19
Supersedes: ADR-0218 in part (decisions 1 and 2 on the setting and amounts, decision 3, and the rejection of `memory.min`)

## Context

ADR-0218 protects the server's memory with `memory.low` at every level, and rejected `memory.min` because it can turn pressure into out-of-memory kills. `memory.low` is best-effort: when the kernel finds nothing else to reclaim, it takes protected memory.

On a host without swap, anonymous memory and `tmpfs` files cannot be evicted. When they fill it, nearly all that is left to take is program code, the server's included. That is the overload the protection exists for. With ADR-0218 in force and reported as granted, such a host froze its server for up to 149 seconds at a time while `server/` counted 80 million breaches of its `memory.low`. See [the measurements](./evidence/server-memory-reservation/README.md).

The server had also peaked at 1.3 GiB, above the 1 GiB it was allowed to protect.

## Decision

1. Protection is `memory.min` at all three levels: `MemoryMin=` in the drop-ins for the service and `system.slice`, and `memory.min` on `server/` and `holders/`.
2. `server/` reserves 10% of memory, at most 2 GiB. `holders/` stays at 5%, at most 512 MiB. Each drop-in grants their sum: 15%, at most 2.5 GiB.
3. The startup log reports the protection as granted only for `memory.min`.

Everything else in ADR-0218 stands.

### Alternatives rejected

- **Keeping `memory.low` and raising it.** The amount is not what fails: the server was below its limit when its pages were taken.
- **Requiring swap.** It relieves the same pressure, but is the operator's choice, and the server must survive without it.

## Consequences

- When memory runs out, the kernel ends a process sooner, outside the server and holders, which keep their out-of-memory score of -500. That is the intended trade: a terminal's process is lost rather than every terminal's connection.
- The reservation covers only memory in use, so an idle server holds back little. What the server and holders leave unused protects other groups of the service, and then of `system.slice`, within the same bound.
- The server can still wait when it asks for new memory on an exhausted host. The reservation covers pages it already has.
