## Why

A bot's Environment › Shell tab is not a usable terminal. It opens with `bash: cannot set terminal process group … Inappropriate ioctl for device` and `bash: no job control in this shell`, and Ctrl+C never interrupts a running command, so the user cannot leave `sleep`, a stuck build or a `su` password prompt. Bots also cannot install software: `sudo` is not in the image and `su` asks for a root password nobody has. markwylde has decided that a bot may be root inside its own container (#822).

The Shell is broken because the bot session launcher, `terminay-run`, starts its supervisor in a new session and then fails, silently, to make the engine's exec terminal that session's controlling terminal. The exec's first process still holds the terminal, and taking it from that process needs `CAP_SYS_ADMIN`, which bot containers do not have.

## What Changes

- `terminay-run` hands the exec's terminal to the session it starts. The exec's first process gives the terminal up, and the supervisor's new session takes it. The session's command leads its own foreground process group, so Ctrl+C, Ctrl+\ and Ctrl+Z reach the command and never the root supervisor. An interactive shell has job control. A plain command such as a device sign-in can be interrupted, and cleanup still completes.
- A session's cleanup (`--kill`, `--interrupt`, the supervisor's own exit) covers every process in the kernel session the supervisor leads, not just its process group. Jobs that an interactive shell puts in process groups of their own are still ended by closing the Shell, Stop and stopping the bot. **BREAKING** for the documented exception: only a command that starts a session of its own (`setsid`) now escapes Stop. Moving to another process group no longer does.
- The bot image installs `sudo`. `bot` gets passwordless sudo (`NOPASSWD: ALL`). `sudo` keeps the command in its Terminay session: `!use_pty`, and `env_keep` for the session nonce. Bot containers keep running without `no-new-privileges` and without dropped capabilities, so `sudo` works from the Shell, the agent's commands and sign-in, on Docker and Podman.
- The bot briefing tells the agent it has passwordless sudo in its own container.
- Specs stop claiming that the `bot` account is a boundary inside the container. Attribution by the engine proxy is bookkeeping, not enforcement, and a root bot can bypass it. This matches ADR-0094: the bot already controls the shared engine.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `bot-environment`: Shell behaves like a normal terminal (job control, Ctrl+C and Ctrl+Z reach the foreground job, no startup warnings, background jobs end with it). New requirement: the bot has passwordless sudo in its own container. Desktop authentication no longer claims the `bot` user cannot read the VNC password.
- `terminay-bots`: the session supervisor leads its own kernel session. Ending a session's process group ends every process in that session. A terminal session's command leads the foreground group. The session view names the `setsid` exception.
- `bot-cli-runtime`: termination cleanup talks about the session's processes rather than a process group.
- `bot-container-engine`: the browser and desktop apps run outside agent sessions rather than outside process groups.
- `bot-engine-proxy`: attribution covers requests made through the proxy, and a bot that is root in its own container can bypass it.

## Impact

- `docker/terminay-bot/bin/terminay-run`: terminal handover, the command's foreground group, and session-wide membership.
- `docker/terminay-bot/Dockerfile`: `sudo` and `/etc/sudoers.d/terminay-bot`. The image fingerprint changes, so existing bots rebuild and update when next idle.
- `packages/server-core/src/botService/memories.ts`: one briefing sentence.
- `src/workspace/bots/BotSessionsPanel.tsx`: the Stop help names the `setsid` exception.
- Tests: `packages/server-core/test/bot-runtime-real.test.mjs` (real image, run by the `Bot MCP real-container ownership` CI job), plus `bot-process.test.mjs`, `bot-environment.test.mjs`, `bot-memories.test.mjs` and `scripts/bots-ui.test.mjs`.
- Security: anything running as `bot` can become root in its own container. That reaches the container's files and processes, its root-only bootstrap, and the raw engine socket the proxy uses. The bot already had full control of the shared engine through its proxy (ADR-0094), so this adds no authority outside the engine. Nothing outside the engine gains authority: the server, the vault, other projects, and terminals all stay out of reach.
