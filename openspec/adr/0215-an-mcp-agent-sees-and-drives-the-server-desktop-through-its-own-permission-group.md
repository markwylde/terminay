# ADR-0215: An MCP agent sees and drives the server desktop through desktop tools under their own permission group

Status: accepted, supersedes ADR-0161, ADR-0146, ADR-0072, ADR-0098, ADR-0100 and ADR-0102 in part
Date: 2026-12-17
Supersedes: ADR-0161 (decision 2, only for frames and input through `desktop_screenshot`, `desktop_windows` and `desktop_act`; status reads, turning the desktop on or off, setup, taking control, the stream and the clipboard stay outside MCP), ADR-0146 (decision 2, only its refusal of these three tools to MCP principals that are not bot executions). ADR-0072 (decision 2's "nothing beyond it" for project reach, only for these three tools). ADR-0098 (its statement that workflow templates are the only server-wide state project reach may write, only for the server desktop these tools drive). ADR-0100 (decision 1's "the tools a workspace-reach chat has", which now excludes these three tools for a bot execution). ADR-0102 ("full control of Terminay" for an opted-in bot, which excludes these three tools)

## Context

An agent can open the server desktop for the user (ADR-0161) but cannot see or use it. Asked to read a page the user had just signed into in the desktop's browser, an agent had nothing to do it with and suggested restarting the browser with a debugging port. Bots already have `desktop_screenshot`, `desktop_windows` and `desktop_act` for their own desktop.

ADR-0146 decision 2 and ADR-0161 decision 2 refuse every frame and input event to MCP principals. Yet ADR-0146 decision 5 already lets any same-account process, including an agent in a terminal, read and drive the display directly through X11. The refusal leaves agents doing the same thing worse, from the shell, with no prompt for the user. ADR-0145 decision 7 rules out a listening helper on the server desktop, which is how the bot tools reach their display.

## Decision

1. **Three desktop tools on the Terminay MCP act on the server desktop**: `desktop_screenshot`, `desktop_windows` and `desktop_act`, with the bot tools' inputs and outputs, except that nothing is launched, no screenshot is written to a file (`savePath`), and there is no `browser_save`.
2. **One implementation.** The server runs the bot desktop's control program once per call, as the server account, with the running display's address and authority cookie in its environment and the request on its input. The program ships with the desktop session files. Nothing listens; ADR-0145 decision 7 stands.
3. **They need a running desktop and never start one.** With no desktop service, or a desktop that is not running, they are reported unavailable and refused with `unsupported_op` before any permission prompt. They never start, turn on, set up or re-examine the desktop.
4. **They have their own permission group, Server desktop, asking by default.** No other operation is in it.
5. **Every terminal and chat, at either reach, may use them.** The desktop is one server-wide trust domain (ADR-0146 decision 4), and a project terminal's agent can already drive it through X11 (decision 5). Reach does not narrow a desktop that has no project boundary; the asking group is the control.
6. **Bot executions are refused them.** A bot drives its own desktop. Its container never reaches the server's display through MCP, and its chat records nothing for them.
7. The display address, cookie and the desktop's failure detail never reach the agent; a refusal names only the coarse state of ADR-0161 decision 3. Every other desktop operation stays outside MCP as ADR-0161 states.
8. **Calls run one at a time.** Two agents' batches never interleave, and a call cut short releases any mouse button it held, in the spirit of ADR-0146 decision 7.

## Alternatives rejected

- **Keep refusing frames and input.** Agents fall back to raw X11 from the shell, which the user is never asked about.
- **A control listener on a unix socket.** It is the helper ADR-0145 decision 7 excludes, and needs supervising.
- **Port the control program to TypeScript.** A second implementation of screen capture, window parsing and action planning that would drift from the bots'.
- **Workspace reach only.** Nearly every agent runs in a project terminal, which is where the motivating request came from, and that agent already reaches the display through X11.
- **Put the tools in Full terminal management.** That group allows by default, and seeing a signed-in browser is a different grant.
- **Offer `browser_save`.** It needs a browser debugging port, which would expose every signed-in session to any local process.

## Consequences

- An allowed agent sees everything on the shared desktop, including other projects' windows and signed-in pages, and can type into them. The default asks each time unless the user grants the session.
- Hosts whose desktop was set up earlier lack the control programs until the user installs them; the tools say which.
- Setup installs `xdotool` and `wmctrl` but not `x11-apps`, whose `man-db` would enable a timer. Screenshots on the server desktop read the display through libX11; the bot image keeps `xwd`.
- `desktop_act` injects input beside any controlling client's RFB stream. Both act on one display; the user sees the agent's pointer move.
- A future desktop MCP capability is weighed against ADR-0146 and this ADR; anything beyond these three tools needs a new decision.
