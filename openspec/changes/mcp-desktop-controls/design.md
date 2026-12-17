## Context

The server desktop (ADR-0145, ADR-0146) is one Xtigervnc display the server supervises through a holder process. `ServerDesktopService` knows its state and, while it runs, its display number, the owner-only X authority cookie, and the resolved system `python3`. Clients see it through an RFB relay over their own Terminay connection. MCP agents can only open a tab for it (`open_desktop`, ADR-0161) and learn its coarse state.

Bots have desktop tools. `terminay-desktop-mcp.mjs` is a stdio MCP server in the bot container that speaks HTTP to `terminay-desktop-control.py`, a listener sharing Chromium's CDP port. The Python program holds the real work: action validation and planning into xdotool argument vectors, `wmctrl -lp` parsing, window actions, and xwd capture decoded and encoded to PNG with only the standard library. Where `xwd` is not installed it reads the root window with libX11's `XGetImage` through `ctypes` instead, so the server desktop does not need `x11-apps`.

Constraints:

- ADR-0145 decision 7: no helper that listens on a port is part of the server desktop.
- ADR-0146 decision 2 and ADR-0161 decision 2 refuse every desktop frame and input to MCP principals; ADR-0161 decision 3 allows only the coarse state. ADR-0146 decision 5 already lets any same-account process, including an agent in a terminal, use the display directly through X11.
- ADR-0072/0098: project reach gets nothing server-wide except workflow templates. ADR-0100/0102: an opted-in bot has a workspace chat's tools.
- ADR-0148: host packages are installed only by the CLI's root helper, from its compiled-in list.
- Security boundaries crossed: the MCP principal boundary (an agent now receives desktop pixels and drives input), the project-reach boundary (the desktop is server-wide), and the bot container boundary (a bot must not reach the server's display).

## Goals / Non-Goals

**Goals:**

- `desktop_screenshot`, `desktop_windows`, `desktop_act` on the Terminay MCP for the server desktop, matching the bot tools' inputs and outputs.
- One implementation of the desktop work, shared with bots.
- A clean, immediate, unprompted refusal when there is no running desktop; nothing ever starts one.
- An ask-by-default permission group.

**Non-Goals:**

- `browser_save`. It needs Chromium's CDP port; the server desktop's browsers run without one, and opening one would hand every signed-in session to any local process.
- `savePath` on screenshots: the MCP surface writes no files (mcp-server security boundary).
- The `launch` action. There is no server desktop launcher; an agent in a terminal starts programs on the display itself.
- Turning on or setting up the desktop from MCP.
- Bot access to the server desktop.

## Decisions

### 1. Run the bot's control program once per call, over stdin and stdout

`terminay-desktop-control.py` gains `--once`. It reads one JSON request `{method, route, params, body}` on stdin, runs it through a `dispatch()` shared with the HTTP handler, writes `{status, payload}` on stdout and exits. `--listen-port` and `--launcher` are required only without `--once`. Changes that also improve the bot service:

- `dispatch()` rejects `window` with `region`.
- A per-call preflight finds `xdotool` and `wmctrl` on `PATH`, and `xwd` or libX11 for screenshots, and answers 424 naming the missing ones and their packages, instead of the helpers swallowing `FileNotFoundError` into zero geometry or a guessed screen size. The bot's "rebootstrapped" wording becomes the same generic message.
- `type` gets a timeout scaled to its length (12 ms a character plus margin), so 5000 characters finish.
- `--max-png-bytes` bounds every capture: a region lowers its zoom first, then any image is subsampled by 2 until it fits, reported as `scale` (below 1 when subsampled) with its origin.
- A batch that fails or is cancelled releases mouse buttons 1 to 3 and the modifier keys (`xdotool mouseup`, `keyup`), so a cut-short drag or key chord never leaves anything held. A cancelled screenshot or window call releases nothing, so it never drops a button the user holds.
- `--deadline-sec` makes `act` stop before an action whose estimated run (typing at 12 ms a character, waits as given) would pass the deadline less a reserve for the screenshot, reporting completed and total, so a long batch is never killed halfway through typing.
- A region is clipped again to the captured image, in case the screen changed size.
- `launch` without `--launcher` is an `ActionError`.

The server spawns `<python> -I -B <assets>/terminay-desktop-control.py --once --display :N --max-png-bytes M` with no shell, `python` the absolute path the desktop service resolved, and an environment of only `DISPLAY`, `XAUTHORITY`, `HOME` and `PATH=/usr/bin:/bin`.

Alternatives:

- Run the HTTP listener on a unix socket. Still a long-lived helper and a socket, against ADR-0145 decision 7.
- Port the Python to TypeScript. The second implementation the issue rules out.
- Import `terminay-desktop-mcp.mjs`. Its module top level deletes `TERMINAY_RUNTIME_*` from `process.env`, and its wording is about bots. The server registers its own descriptions and formats the same result shape, with the scale formula correct for scales below 1.

`scripts/stage-desktop-session.mjs` copies the program into `@terminay/remote-desktop`'s `dist/session-assets/`, as it already copies the bot's session script. `server-core`, which already depends on `@terminay/remote-desktop`, resolves the path, so `apps/terminay-server` needs no new dependency.

### 2. The service hands out a control target, never more

`ServerDesktopService.controlTarget()` returns `{ display, environment: { DISPLAY, XAUTHORITY }, python, program }` only while the holder is alive and running a display, otherwise `undefined`. It ignores the server's own `DISPLAY`, never examines the host and never starts the holder. The service's last `status.state` names the state in a refusal, mapped through ADR-0161's closed set and notes; no reason or command passes.

### 3. Parsers and an adapter in the MCP layer

`desktopControlTools.ts` parses and bounds parameters (window id pattern, region integers ≥ 0, window action and geometry, batch shape and limits, numbers accepted for coordinates as the bot schema does, `launch` and unknown fields refused). These run in `validateBeforeAsking`, so a malformed call never asks; checks that need the live screen (bounds, current window ids) run in the program after approval.

`desktopControlAdapter.ts` takes `target()` and a `run(request, signal)` seam. The default runner serialises calls through one promise queue. Each call's 100 s budget (under the 120 s control deadline) starts when it reaches the adapter, so queue time counts; a call with under 15 s left is refused with `timeout` unstarted. The runner spawns the program in its own process group with `--deadline-sec` 8 s inside what is left, sends SIGTERM to the group on abort or at the budget and SIGKILL 2 s later, so the xdotool it waits on dies with it. Failure messages have the display address and authority path replaced before they reach the agent. It maps 400 to `bad_request`, 424 to `unsupported_op` with the install hint, the timeout to `timeout`, and anything else to `internal` with the program's message. A result is `{ text, image?, failed? }`: `failed` marks a batch that stopped partway.

### 4. Refusals before the policy, with a reason

Order in the dispatcher: a bot caller is refused first (same message whatever the state); then `operationAvailable` treats the three ops as available only while `controlTarget()` answers, with a new optional `unavailableReason(op)` supplying "There is no desktop environment on this server" or "There is no desktop environment to use: the server desktop is <state>. <note>". `get_mcp_capabilities` lists them unavailable in the same cases, including through `mcpToolAvailability()` in `host.ts`. All of this precedes the permission gate. The adapter re-checks the target after approval, so a desktop that stopped meanwhile is refused the same way.

### 5. Bots are refused, not recorded

A `context.bot` caller is refused the three ops with `unsupported_op`, and capabilities mark them unavailable for it. Bots already have same-named tools for their own desktop, and a container reaching the server's display would be new reach. They stay out of `BOT_ACTION_OPERATIONS`; a test pins that. This narrows ADR-0100 decision 1 and ADR-0102, recorded in ADR-0215.

### 6. Any terminal or chat, any reach

The desktop is one server-wide trust domain (ADR-0146 decision 4), and a project terminal's agent can already drive it through X11 (decision 5). Restricting to workspace reach would refuse the agent that asked in the issue while leaving its shell access untouched. ADR-0215 supersedes ADR-0072 decision 2 and ADR-0098 in part for this.

### 7. A new permission group, ask by default

`serverDesktop` ("Server desktop") joins `MCP_PERMISSION_GROUPS` with default `ask`, the server settings defaults and normalisation, and a row in Settings > AI > Terminay MCP whose description says it covers the shared desktop, every project's windows and signed-in pages. Scopes: `desktop_screenshot` read, `desktop_windows` and `desktop_act` write. Approval details list the window or region, the window action and geometry, or each action with typed text in a code block, line breaks and tabs named as keys, and control, format (bidi, zero-width), separator and unassigned characters shown as `[U+XXXX]`. Chat activity wording describes the three calls.

### 8. Images travel as MCP image content

The three ops join `CONTROL_LARGE_RESPONSE_OPERATIONS` (1.5 MiB). The PNG budget passed to the program is 1 MiB, leaving room for base64. In `stdio.ts` a desktop result becomes `[text, image?]` content, followed by any window model context, with `isError: true` when `failed`, instead of the `<op> ok\n<json>` envelope, so the base64 is not repeated as text. The tool schemas are loose objects: an argument the tool does not take, such as `savePath`, reaches the server and is refused there with `bad_request`, after the policy.

### 9. Setup installs the control programs

`xdotool` and `wmctrl` join the CLI's `DESKTOP_PACKAGES` and the server's `SERVER_DESKTOP_PACKAGES` (kept equal by an existing test). A new `DESKTOP_CONTROL_PROGRAMS` list is checked beside `DESKTOP_BROWSERS` in `missingDesktopInstall()` and `terminay doctor`, so running the install again on an older desktop adds them. They are not in `REQUIRED_PROGRAMS`, so an existing desktop does not fall back to needs-setup. `x11-apps` is left out: its hard dependency `man-db` enables `man-db.timer`, and desktop setup must enable no unit (the systemd setup test checks this). Screenshots read the display through libX11 instead, which Xtigervnc and xdotool already pull in; the bot image keeps `xwd`.

### 10. Specs and other changes

The behaviour lives in the new `mcp-desktop-control` capability. The `mcp-server` security boundary and bot capability requirements, and the `mcp-permissions` policy settings requirement, are modified here. The unarchived `mcp-open-server-desktop` change also modifies the security boundary and says the state is the only desktop fact; its deltas are updated in this change to name the desktop tools, so whichever archives last leaves a coherent main spec. `@covers` tags for `mcp-desktop-control` are added at archive, when the capability exists in `openspec/specs/` and `scripts/spec-coverage.mjs` can resolve them.

## Risks / Trade-offs

- [An agent sees whatever is on the shared desktop, including other projects' windows and signed-in pages] → Ask by default, the Settings row says so, Never allow is available; ADR-0215 records it.
- [A screenshot exceeds the reply budget] → zoom lowered then subsampled in the program, scale reported.
- [The user and the agent drive the pointer at once] → the descriptions say to screenshot before acting again; calls are serialised between agents.
- [Hosts set up earlier lack xdotool/wmctrl] → a clear error naming the packages; running the install again adds them.
- [Out-of-screen coordinates or stale window ids are only caught after approval] → the program refuses them with `bad_request` before any input.
- [Python startup per call] → about 50 ms beside a screen capture.

## Migration Plan

No stored state changes. The new setting defaults to ask through normalisation. Rollback removes the tools; a stored `serverDesktop` policy is ignored by older servers.

## Open Questions

None. ADR-0215 records the supersessions.
