## 1. Reproduce

- [x] 1.1 Add real-image tests to `packages/server-core/test/bot-runtime-real.test.mjs` for the Shell-tab exec (`terminay-run <sid> -- /bin/bash -i`, root, TTY). Cover: job control on with no warning; Ctrl+C ends `sleep 100` (status 130) and a `su` password prompt; Ctrl+Z stops a job; `--kill` ends a background job and a background `sudo` job. Add a plain TTY command interrupted by Ctrl+C whose supervisor still retires its record. Add a test that `bot` runs `sudo -n true` and `sudo -n id` from a session and from the Shell. Verified: all three tests fail on unchanged code against `terminay-bot:local` (job-control warning; `sudo` exit 127; Ctrl+C never ends the command).

## 2. Terminal handover and session-wide cleanup

- [x] 2.1 In `docker/terminay-bot/bin/terminay-run`, release the exec TTY in the outer process (`SIGHUP` ignored, `TIOCNOTTY`). The supervisor restores `SIGHUP`, calls `setsid()` and takes the TTY (`TIOCSCTTY` 0, then 1). Verified by 1.1 on a rebuilt image and a source-order unit test in `bot-process.test.mjs`.
- [x] 2.2 On a TTY, the command calls `setpgid(0, 0)` and `tcsetpgrp` before exec, so terminal signals never reach the supervisor. Verified by 1.1's plain-command Ctrl+C test.
- [x] 2.3 Count cleanup, `--interrupt` and nonce-fallback membership by kernel session id. The leader check also requires the leader to still lead its session. Verified by a `session_members` unit test with stubbed `/proc` in `bot-process.test.mjs`, the existing kill/interrupt unit tests, the real-engine `5.3` test, and 1.1's background-job assertions.

## 3. Sudo

- [x] 3.1 Install `sudo` and `/etc/sudoers.d/terminay-bot` in `docker/terminay-bot/Dockerfile`, in a layer after the `bot` user: `!use_pty`, `env_keep` for `TERMINAY_SESSION` and `TERMINAY_SESSION_NONCE`, `NOPASSWD: ALL`, mode 0440, checked with `visudo -cf`. Verified by 1.1's sudo tests on a rebuilt image.
- [x] 3.2 Pin that bot container create options carry no `no-new-privileges` and no `--cap-drop` in `packages/server-core/test/bot-environment.test.mjs`. Check sudo under Podman's default capability set (no `AUDIT_WRITE`). Verified by that test and a manual `docker run` with Podman's capability set: sudo succeeds and only logs an audit warning.
- [x] 3.3 Add the sudo sentence to `BOT_ENVIRONMENT_NOTE` in `packages/server-core/src/botService/memories.ts`, with a test in `bot-memories.test.mjs`. Verified by that test.

## 4. Wording and docs

- [x] 4.1 Make the Stop help in `src/workspace/bots/BotSessionsPanel.tsx` name the `setsid` exception, and assert it in `scripts/bots-ui.test.mjs`. Verified by that test.
- [x] 4.2 Update the `terminay-run` docstring, log messages, ADR README index (ADR-0170) and spec deltas (bot-environment, terminay-bots, bot-cli-runtime, bot-container-engine, bot-engine-proxy). Verified by `openspec validate --all` and a grep showing that no main-spec sentence keeps a claim this change makes false.

## 5. Code review fixes

- [x] 5.0 The supervisor ignores SIGINT and SIGQUIT from `setsid()` on, and waits with `WUNTRACED`, continuing a command that Ctrl+Z stopped. The command resets SIGINT, SIGQUIT, SIGPIPE and SIGXFSZ before exec. sudo's `env_keep` adds `DISPLAY` and `DBUS_SESSION_BUS_ADDRESS`. Verified by real-image tests: Ctrl+Z on a plain terminal command finishes it; `yes | head -1` in the Shell prints no `Broken pipe`; `sudo` keeps the nonce and bus.

## 6. Verify

- [x] 6.1 Rebuild the bot image from this tree and run 1.1's tests: they pass. Record the before and after output for the PR.
- [x] 6.2 Run `npm run lint`, typecheck, the bounded server-core `node --test` suites touched, `scripts/bots-ui.test.mjs`, and `openspec validate --all`. Verified by their exit status.
