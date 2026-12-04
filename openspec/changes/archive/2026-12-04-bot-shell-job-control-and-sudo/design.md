## Context

`BotShellService` opens Environment › Shell as an engine exec with a TTY:
`terminay-run <sid> -- /bin/bash -i`, as root. Device sign-in does the same with
a plain command. runc makes the exec's first process (the outer `terminay-run`)
a session leader whose controlling terminal is the TTY. `terminay-run` then
forks a supervisor that calls `setsid()` and tries `TIOCSCTTY` with `force=1`.
The terminal belongs to the outer process's session, and taking it from that
session needs `CAP_SYS_ADMIN`. Bot containers do not have that capability, so
the ioctl fails with `EPERM` and the error is swallowed. bash then has no
controlling terminal: `tcsetpgrp` fails with `ENOTTY`, and bash prints "no job
control". Ctrl+C reaches nothing.

Cleanup (`--kill`, `--interrupt`, the supervisor's own exit) treats the
supervisor's process group as the session. With job control, bash moves every
job into a process group of its own, so cleanup by group would miss them.

The bot image has no `sudo`. The bot container's create options
(`environment.ts`) set neither `--cap-drop` nor `no-new-privileges`. Docker's
default capabilities include `SETUID`, `SETGID` and `AUDIT_WRITE`. Podman's
defaults leave out `AUDIT_WRITE`. Debian's sudo then logs
`unable to send audit message` but still runs the command (checked with
`--cap-drop AUDIT_WRITE` and with Podman's exact default capability set).
The Files helper (`files.ts`) drops every capability and keeps doing so.

## Goals / Non-Goals

**Goals:**

- Shell starts with job control and prints no warnings. Ctrl+C, Ctrl+\ and
  Ctrl+Z reach its foreground job.
- A terminal command without job control (sign-in) can be interrupted with
  Ctrl+C. The supervisor survives it and finishes its cleanup.
- `--kill`, Stop and stopping the bot still end everything a session started,
  including job-controlled jobs and `sudo` commands.
- `bot` has passwordless sudo in its own container, from every entry point.

**Non-Goals:**

- A supervisor-owned pseudo-terminal relay.
- Changing the Files helper's or any probe container's restrictions.
- Ending processes that call `setsid()` themselves, such as
  `terminay-source`'s commands, which manage their own sessions. Stopping the
  bot still ends them.
- Closing a Shell faster. Interactive bash ignores SIGTERM, so `--kill` still
  waits the 5 s grace before sending SIGKILL, as it does today.

## Decisions

1. **Hand the terminal over instead of stealing it.** When stdin is a TTY, the
   outer `terminay-run` ignores `SIGHUP` and calls `TIOCNOTTY` before it forks.
   As the session leader, that detaches the terminal from its session. The
   supervisor restores `SIGHUP` to its default, so nothing it starts inherits
   the ignore across exec. It then calls `setsid()` and `TIOCSCTTY(0)`, which
   needs no capability for a terminal that has no session. `TIOCSCTTY(1)` is
   the fallback. Without a terminal, the supervisor logs and carries on as
   today.
   *Alternatives:* adding `CAP_SYS_ADMIN` (far broader); a relaying pty pair
   (copies every byte, and must forward resizes and signals).
   *Boundary:* inside the bot container. The engine still owns the TTY, and the
   server still relays it. A hangup now reaches the supervisor's session, which
   treats `SIGHUP` as the end of the session.

2. **The command leads the foreground group; the supervisor is shielded.** On
   a terminal, the forked command calls `setpgid(0, 0)` and `tcsetpgrp` (with
   `SIGTTOU` ignored around the call) before it drops privileges and execs.
   Terminal signals then reach the command. The supervisor ignores SIGINT and
   SIGQUIT from `setsid()` on, so a keypress in the moment before the command
   takes the foreground cannot kill it before cleanup. Every command starts with
   default dispositions for SIGINT, SIGQUIT, SIGPIPE and SIGXFSZ, so it inherits
   neither the supervisor's settings nor CPython's. The supervisor waits with
   `WUNTRACED`. If Ctrl+Z stops a command that has no shell to resume it (a
   sign-in), the supervisor continues it, so the terminal never hangs. An
   interactive shell ignores SIGTSTP itself and stops only its own jobs.
   Without a terminal, the command stays in the supervisor's group, as today.
   *Alternatives:* ignoring SIGTSTP in the command (a shell would pass that on
   to its jobs, so Ctrl+Z would stop nothing); leaving the command in the
   supervisor's group (Ctrl+C would raise `KeyboardInterrupt` in the root
   supervisor and skip cleanup).

3. **A session is the supervisor's kernel session.** Membership for cleanup,
   `--interrupt` and the stale-record nonce fallback is every running process
   whose session id (`/proc/<pid>/stat` field 6) is the leader's pid. The
   leader check also requires the recorded pid to still lead its session.
   Records keep their shape. The pid is both the group id and the session id.
   While the leader is alive, `--kill` still signals the leader's group (the
   supervisor alone on a terminal). The supervisor then ends the rest of its
   session.
   *Boundary:* the nonce still guards a reused id when the leader is gone.

4. **sudo stays in the session.** `/etc/sudoers.d/terminay-bot`
   (0440, checked with `visudo -cf`) sets `Defaults:bot !use_pty`, so sudo
   starts no pty and no session of its own. It also sets
   `env_keep += "TERMINAY_SESSION TERMINAY_SESSION_NONCE DISPLAY
   DBUS_SESSION_BUS_ADDRESS"`, so a root command still matches the nonce
   fallback and uses the session's bus. A D-Bus client cannot autolaunch a
   daemon that would escape the session. Last, it grants
   `bot ALL=(ALL:ALL) NOPASSWD: ALL`. The `RUN` comes after the `bot` user, so
   the large application layers stay cached. Create options stay free of
   `no-new-privileges` and `--cap-drop`, and a unit test pins that.
   *Boundary:* the bot container is no longer split into a `bot` part and a
   root part. Root reaches the container's root-only bootstrap and the raw
   engine socket behind the proxy. The bot already had full control of the
   shared engine through its proxy (ADR-0094, Shared engine control remains
   unrestricted), so this gives it no new authority outside the container.
   Attribution is bookkeeping, as bot-engine-proxy already says.

5. **The briefing says so.** `BOT_ENVIRONMENT_NOTE` gains one sentence: the
   agent has passwordless sudo, for example `sudo apt-get install -y
   <package>`.

## Risks / Trade-offs

- [A root bot can tamper with its session records or kill its supervisor.] →
  This only disturbs its own container's cleanup. The server already blocks a
  bot whose cleanup is unconfirmed, and stopping the bot ends everything.
- [A root bot can read the VNC password from its bootstrap.] → The password
  opens only that bot's own desktop, on the container's loopback, which the bot
  already drives through `DISPLAY=:1`. View-only enforcement is in the server
  relay. The spec now says only root can read it, and no secret the bot must
  not see may be delivered into its container.
- [A root bot can leave root-owned files in `/home/bot`.] → The Files helper and
  image reads run as the bot's uid, so they report a permission error for those
  files, as for any unreadable file. The bot can fix the ownership with sudo.
- [Session-wide cleanup now ends a command that only changed its process
  group.] → That is the intent. Desktop apps and the browser are started by the
  desktop service outside agent sessions, so they are unaffected.
- [Podman logs an audit warning on every sudo.] → It is cosmetic, and sudo
  succeeds. Adding `AUDIT_WRITE` is not worth widening the default set.
- [Image fingerprint changes.] → Bots rebuild once and update when idle.

## Migration Plan

Ship with the image. A container that is still running keeps the old launcher
until it is updated. The new launcher reads old records unchanged. Roll back by
reverting this change; the image then rebuilds.

## Open Questions

None. ADR-0170 supersedes ADR-0089's process-group launcher and its root-only
separation from the `bot` user.
