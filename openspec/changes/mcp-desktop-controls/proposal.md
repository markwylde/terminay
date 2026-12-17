## Why

An agent in a Terminay terminal can put the server desktop in front of the user with `open_desktop`, but it cannot see or use it. Asked to read a page the user had just signed into in the desktop's browser (a router admin panel), the agent had no way to do it and fell back to suggesting a browser restart with a debugging port, or driving the display by hand from the shell (issue #1264).

Bots already have eyes and hands on their own desktop: `desktop_screenshot`, `desktop_windows` and `desktop_act`, backed by `docker/terminay-bot/bin/terminay-desktop-control.py`. The server's agents should get the same tools for the server desktop, without a second implementation.

## What Changes

- Three new Terminay MCP tools acting on the server desktop, the one `open_desktop` shows:
  - `desktop_screenshot`: the whole screen, one window, or a region enlarged up to 4x, as an image with the screen size, pointer position and active window title.
  - `desktop_windows`: list the application windows, or focus, close, move/resize, maximize or restore one.
  - `desktop_act`: a batch of pointer, click, drag, scroll, type, key and wait actions, followed by a fresh screenshot unless `screenshot: false`.
- The work is done by the bot's desktop control program, run once per call by the server as the server account against the running desktop's display. Its action planning, window parsing and xwd-to-PNG encoding are shared, not copied. No listener is started (ADR-0145 decision 7 stands).
- When the server has no desktop, or it is not running, every desktop tool fails at once with `unsupported_op` and a message saying there is no desktop environment, before any permission prompt. No tool starts, turns on, or sets up the desktop. `get_mcp_capabilities` reports the tools unavailable then.
- A new MCP permission group, **Server desktop**, holds the three tools. Its default is **Ask permission**. It appears in Settings > AI > Terminay MCP with the other groups.
- Bot executions are refused the tools (`unsupported_op`) and see them unavailable: a bot has its own desktop and its own tools of the same names. So the tools are not added to `BOT_ACTION_OPERATIONS`, and a bot's chat records nothing for them.
- Server desktop setup also installs `xdotool`, `wmctrl` and `x11-apps` (for `xwd`), and running the install again adds them to a desktop set up earlier. Without them the tools fail with a message naming the packages.
- Any terminal or chat may use the tools, at project or workspace reach: the desktop is server-wide and a terminal's agent can already reach it through X11. The asking group is the control.
- Screenshots are never written to files (no `savePath`), and a refusal names only the desktop's coarse state, never its failure detail.
- `browser_save` is not offered: the server desktop's browsers run without a debugging port, and adding one would expose every signed-in session to any local process.
- New ADR-0215 supersedes ADR-0161, ADR-0146, ADR-0072, ADR-0098, ADR-0100 and ADR-0102 in part. An MCP caller that is not a bot execution, at either reach, may see and drive the server desktop through these tools, under their own permission group.

## Capabilities

### New Capabilities

- `mcp-desktop-control`: the Terminay MCP's server desktop tools: what each does, where they are offered, how they fail with no desktop, their permission group and default, the callers refused them, and the programs setup installs for them.

### Modified Capabilities

- `mcp-server`: the security boundary names the server desktop tools among what the surface exposes, and the bot execution capability excludes them.
- `mcp-permissions`: the policy settings list twelve groups, with Server desktop asking by default.

The unarchived `mcp-open-server-desktop` change's deltas, which say the desktop's state is the only desktop fact an agent receives, are updated to name these tools, so the two changes archive coherently in either order.

## Impact

- `docker/terminay-bot/bin/terminay-desktop-control.py`: a one-shot mode that reads one request on stdin and writes one JSON reply, refuses `launch` when no launcher is given, and shrinks a full-screen PNG that would not fit the reply.
- `scripts/stage-desktop-session.mjs`: ships the control program with the desktop session assets of `@terminay/remote-desktop`.
- `packages/server-core/src/serverDesktop/`: the control target (display, cookie, Python, program path), and the setup package list.
- `apps/terminay-cli/src/desktop.ts`, `apps/terminay-cli/src/commands/doctor.ts`: the packages the root helper installs, and the control programs checked beside the browsers.
- `packages/server-core/src/agentChat/activity.ts`, `packages/server-core/src/pixel/index.ts`: chat activity wording and Pixel's instruction.
- `packages/server-core/src/mcpApprovals/index.ts`, `packages/server-core/src/settings/defaults.ts`, `src/terminalSettings.ts`, `src/types/settings.ts`: the `serverDesktop` group, its label, default and settings row.
- `apps/terminay-server/src/mcp/`: tool parsing and adapter (new `desktopControlTools.ts`, `desktopControlAdapter.ts`), dispatcher tables, availability and bot refusal, control endpoint operation list and large-response set, stdio tool registration with image results, host wiring, terminal adapter capability list, and approval wording.
- Tests: Python unit tests for the one-shot mode, adapter and parser tests including the no-desktop path, dispatcher permission/availability/bot tests, stdio tool-list and image-result tests, settings tests, and an E2E screenshot of the new settings row.
- Tool descriptions: `open_desktop` no longer says the agent never sees the desktop.
- `openspec/adr/README.md`: the ADR-0215 row.
