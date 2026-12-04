# ADR-0170: A bot is root in its own container, and a bot session is a kernel session

Status: accepted, supersedes ADR-0089 (session launcher and root separation only)
Date: 2026-12-04
Supersedes: ADR-0089 (decision 2's "launcher that gives each session its own process group" and the separation of the `bot` user from root-only container state; its other decisions continue as modified by ADR-0091 to ADR-0094)

## Context

Under ADR-0089, each agent runs as the container's `bot` user, under a launcher
that gives each session its own process group, and root-only state such as the
desktop bootstrap and session records is kept away from that user. ADR-0098
and ADR-0096 build on those process groups.

With that design, bots could not install software: `sudo` was not in the image
and nobody had a root password. Environment › Shell had no job control, because
its launcher could not take the exec's terminal as the session's controlling
terminal without `CAP_SYS_ADMIN`. Once a shell has job control, its jobs leave
the launcher's process group, so cleanup by group would miss them (#822).
markwylde decided that a bot may be root in its own container.

## Decision

1. The `bot` user has passwordless sudo in its own container. A sudo command
   stays in its Terminay session (no pty of its own, and it keeps the session
   nonce). Bot containers are created without `no-new-privileges` and without
   dropped capabilities. Helper and probe containers keep their own
   restrictions. Inside a bot's container, the `bot` account is not a boundary.
   The bot already has full control of the shared engine (ADR-0094), so no
   secret the bot must not read may be delivered into its container.
2. `terminay-run` hands an exec terminal to the session it starts: the exec's
   leader releases it (`TIOCNOTTY`), and the supervisor's new session takes it
   (`TIOCSCTTY`). The session's command leads the foreground process group, so
   terminal signals never reach the root supervisor. No capability is added.
3. A bot session is the supervisor's kernel session. Cleanup, interruption and
   the stale-record nonce fallback cover every process in that session, in any
   process group. Only a process that starts a session of its own leaves it,
   and stopping the bot still ends that process. "Outside execution process
   groups" in ADR-0098 now means outside agent sessions.

## Consequences

- Shell, sign-in and agent commands behave as on a normal terminal, and can
  use `sudo apt-get install`.
- Root-only files in a bot's container no longer hide anything from that bot,
  including the raw engine socket behind its proxy. Proxy attribution is
  bookkeeping that a root bot can bypass.
- A bot can disturb its own session records. The server already blocks a bot
  whose cleanup is unconfirmed, and stopping the bot ends everything.
- A command that only changes its process group is now ended by Stop.
