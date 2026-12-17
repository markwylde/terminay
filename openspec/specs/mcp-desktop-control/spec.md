# mcp-desktop-control Specification

## Purpose

TBD - created by archiving change mcp-desktop-controls. Update Purpose after archive.

## Requirements

### Requirement: Server desktop screenshot tool

The Terminay MCP SHALL offer `desktop_screenshot`, which captures the server desktop, the display `open_desktop` shows, as a PNG image. With no argument it SHALL capture the whole screen. With `window`, a window id from `desktop_windows`, it SHALL capture only that window. With `region` (`x`, `y`, `width`, `height` in screen pixels) it SHALL capture that area clipped to the screen, enlarged by the largest whole factor, at most 4, that fits the screen size. It SHALL NOT write the image to a file.

#### Scenario: Whole screen

- **WHEN** an agent calls `desktop_screenshot` with no arguments while the desktop runs
- **THEN** the result carries a PNG image of the whole screen and text giving the screen size, pointer position and active window title

#### Scenario: Zoomed region

- **WHEN** an agent calls `desktop_screenshot` with region `{x: 100, y: 100, width: 200, height: 100}` on a 1280x800 screen
- **THEN** the image is that area enlarged 4x, and the text gives origin 100,100 and scale 4

#### Scenario: One window

- **WHEN** an agent calls `desktop_screenshot` with the id of an open browser window
- **THEN** the image is that window alone, and the text gives the window's id, title and screen origin

#### Scenario: Window not on screen

- **WHEN** an agent names a window id that is not in the current list, or a window that is minimized
- **THEN** the call fails with `bad_request` and nothing is captured

### Requirement: Screenshot arguments are checked

`desktop_screenshot` SHALL fail with `bad_request` when it is given both `window` and `region`, a region with a width or height below 1 or a negative origin, a region wholly outside the screen, or any other argument such as a file path.

#### Scenario: Window and region together

- **WHEN** an agent passes both `window` and `region`
- **THEN** the call fails with `bad_request` and nothing is captured

#### Scenario: Region off screen

- **WHEN** an agent asks for a region starting at x 5000 on a 1280x800 screen
- **THEN** the call fails with `bad_request`

### Requirement: Screenshots fit the reply

Every screenshot, whether whole screen, window or region, SHALL fit the tool's reply. One that would not SHALL be returned at a smaller scale, lowering a region's enlargement first and then halving the resolution, rather than fail. The text SHALL give the scale and screen origin whenever the image is not the whole screen at full size, so that screen x is origin x plus image x divided by the scale, and the same for y.

#### Scenario: Large whole screen

- **WHEN** a whole-screen capture of a busy 3840x2160 desktop would exceed the reply limit
- **THEN** the image is returned at half or quarter size, and the text gives origin 0,0 and the scale below 1

### Requirement: Server desktop windows tool

The Terminay MCP SHALL offer `desktop_windows`. With `action` `list`, or none, it SHALL return each application window on the server desktop with its id, title, screen position and size, owning process id when known, and which one has keyboard focus. Windows the desktop shell draws on every workspace, such as its panel and background, SHALL NOT be listed.

#### Scenario: Listing windows

- **WHEN** an agent calls `desktop_windows` while a browser window is open on the desktop
- **THEN** the result lists the browser window with its id, title, position, size and focus, and not the desktop panel

### Requirement: Window actions

`desktop_windows` with `action` `focus`, `close`, `move`, `maximize` or `restore` and a `windowId` from the current list SHALL apply that action and return the list afterwards. `focus` gives the window keyboard focus; `close` asks it to close as its close button would; `move` takes at least one of `x`, `y`, `width` and `height` within the screen; `maximize` and `restore` toggle full-screen size. A window id not in the current list, or a `move` with no geometry, SHALL fail with `bad_request` and change nothing.

#### Scenario: Focusing a window

- **WHEN** an agent calls `desktop_windows` with action `focus` and the browser window's id
- **THEN** that window has keyboard focus and the returned list marks it focused

#### Scenario: Moving a window

- **WHEN** an agent calls `desktop_windows` with action `move`, a window id, x 0 and width 640
- **THEN** the window's left edge is at 0 and it is 640 pixels wide in the returned list

#### Scenario: Move without geometry

- **WHEN** an agent calls `desktop_windows` with action `move` and only a window id
- **THEN** the call fails with `bad_request` and no window changes

#### Scenario: Stale window id

- **WHEN** an agent names a window id that is not in the current list
- **THEN** the call fails with `bad_request` and no window changes

### Requirement: Server desktop act tool

The Terminay MCP SHALL offer `desktop_act`, which runs a batch of actions in order on the server desktop: `move`, `click` (button, count 1 to 3), `double_click`, `right_click`, `drag`, `scroll` (direction, amount 1 to 25), `type`, `key` (xdotool key names joined with `+`, separated by spaces) and `wait`. Coordinates SHALL be screen pixels. Unless `screenshot` is `false`, the result SHALL end with a fresh whole-screen screenshot.

#### Scenario: Clicking and typing

- **WHEN** an agent calls `desktop_act` with a click on the address bar, a `type` of a URL ending in a newline, and a `wait`
- **THEN** the actions run in order, the result says all three completed, and it carries a fresh screenshot

#### Scenario: No screenshot

- **WHEN** an agent calls `desktop_act` with `screenshot: false`
- **THEN** the result says how many actions completed and carries no image

### Requirement: Act batches are checked before they run

A `desktop_act` batch SHALL hold 1 to 50 actions, each `type` at most 5000 characters, each `wait` at most 10 seconds and all waits at most 30 seconds. The whole batch SHALL be checked before any action runs, and an invalid action, including a coordinate outside the screen or a key name that is not a key, SHALL fail the call with `bad_request` naming it. Starting a program SHALL NOT be an action.

#### Scenario: Invalid batch

- **WHEN** a batch's third action is a click outside the screen
- **THEN** the call fails with `bad_request` naming `actions[2]`, and no action in the batch runs

#### Scenario: Launch is not an action

- **WHEN** an agent sends an action of type `launch`
- **THEN** the call fails with `bad_request` and nothing starts

#### Scenario: Long text is typed

- **WHEN** an agent types 5000 characters in one `type` action
- **THEN** the text is typed in full, and the call does not time out while typing

### Requirement: A batch that stops partway says so

When an action fails while running, or the next action would not finish within the call's time limit, `desktop_act` SHALL stop before going further, report the call as an error, and say how many actions completed and why it stopped. It SHALL still carry the fresh screenshot unless `screenshot` is `false`. A batch that stops on a failure, or is ended early by the caller cancelling or the time limit, SHALL release the mouse buttons and modifier keys it may have been holding down. Ending a screenshot or window call early SHALL NOT release anything.

#### Scenario: Window closes mid-batch

- **WHEN** the second of four actions fails because its target went away
- **THEN** the result is an error saying 1 of 4 actions completed and why, with a screenshot

#### Scenario: Cancelled during a drag

- **WHEN** the caller cancels a `desktop_act` call while its drag holds the left button down
- **THEN** the call ends and the left button is released

#### Scenario: A batch longer than the time limit

- **WHEN** a batch's first action is a short key press and its second types 5000 characters, and the call has too little time left to type them
- **THEN** the result is an error saying 1 of the actions completed and the next was not started, with a screenshot, and no part of the text is typed

### Requirement: Desktop tools need a running desktop

The desktop tools SHALL act only on a server desktop that is running when called. Where the server has no desktop, such as Terminay Desktop's embedded server, or its desktop is not running, each desktop tool SHALL fail at once with `unsupported_op` and a message saying there is no desktop environment. This refusal SHALL come before the permission policy, so it never asks.

#### Scenario: Server without a desktop

- **WHEN** an agent of Terminay Desktop's embedded server calls `desktop_screenshot` with the Server desktop group set to Ask permission
- **THEN** the call fails with `unsupported_op` saying there is no desktop environment, and no approval is requested

#### Scenario: Desktop stops while an approval is pending

- **WHEN** the user allows a pending `desktop_act` after the desktop has been turned off
- **THEN** the call fails with `unsupported_op` saying there is no desktop environment, and the desktop stays off

### Requirement: The refusal names only the desktop's state

Where the server has a desktop that is not running, the refusal SHALL name its state from the closed set `open_desktop` reports and say the user turns it on or sets it up from a desktop tab. It SHALL NOT carry the failure reason, setup command, display number, or controller identity.

#### Scenario: Desktop turned off

- **WHEN** the server desktop is off and an agent calls `desktop_act`
- **THEN** the call fails with `unsupported_op` saying the desktop is off and the user turns it on from a desktop tab

#### Scenario: Failed desktop

- **WHEN** the server desktop failed to start and an agent calls `desktop_screenshot`
- **THEN** the message names the state `failed` and carries neither the failure reason nor any setup command

### Requirement: Desktop tools never start the desktop

No desktop tool SHALL start, turn on, set up, or re-examine the server desktop, whatever its state.

#### Scenario: Off desktop stays off

- **WHEN** an agent calls each desktop tool while the desktop is off
- **THEN** every call is refused and the desktop is still off

### Requirement: Desktop tool calls are bounded

Each desktop tool call SHALL finish, fail, or be cancelled within the control request's time limit, counting time spent waiting for another caller's call. One that cannot finish SHALL fail with `timeout` rather than hang, one that waited too long to start SHALL fail with `timeout` without running, and cancelling the call SHALL stop its work and every process it started. Calls from all callers SHALL run one at a time, so two batches never interleave their input.

#### Scenario: Stuck display

- **WHEN** the display stops answering while a `desktop_screenshot` runs
- **THEN** the call fails with `timeout` within the control request's limit and leaves no process running

#### Scenario: Two agents act at once

- **WHEN** two agents each call `desktop_act` with a typing batch at the same moment
- **THEN** one batch's text is typed in full before the other's begins

#### Scenario: Waiting too long behind another call

- **WHEN** an agent's call waits behind another call until too little of its time limit is left
- **THEN** it fails with `timeout`, saying the desktop was busy, and nothing of it runs

### Requirement: Missing control programs are named

When the desktop runs but `xdotool` or `wmctrl` is not installed, or neither `xwd` nor libX11 is there to take a screenshot, every desktop tool SHALL fail with `unsupported_op` and a message naming the missing programs and the packages that provide them. It SHALL NOT return partial or guessed results, and SHALL NOT install anything.

#### Scenario: xdotool missing

- **WHEN** the desktop runs but `xdotool` is not installed and an agent calls `desktop_windows`
- **THEN** the call fails with a message naming `xdotool` and its package, and nothing is installed

### Requirement: Desktop tools in capability reporting

`get_mcp_capabilities` SHALL report `desktop_screenshot`, `desktop_windows` and `desktop_act` available only while the server desktop runs and the caller is not a bot execution, and unavailable otherwise.

#### Scenario: Desktop running

- **WHEN** a terminal's agent calls `get_mcp_capabilities` while the server desktop runs
- **THEN** the three desktop tools are reported available

#### Scenario: No desktop

- **WHEN** an agent calls `get_mcp_capabilities` on a server whose desktop is off
- **THEN** the three desktop tools are reported unavailable

### Requirement: Desktop tools reach every terminal and chat

A terminal at project or workspace reach, and a chat, SHALL be able to use the desktop tools, subject to the Server desktop policy. The desktop is one server-wide surface: a project-reach caller sees and drives windows of every project.

#### Scenario: Project terminal reads the desktop browser

- **WHEN** an agent in a project terminal calls `desktop_screenshot` and the user allows it
- **THEN** it receives the screenshot, including windows started from other projects

#### Scenario: Chat asks in the chat

- **WHEN** Pixel calls `desktop_act` with the Server desktop group at Ask permission
- **THEN** the approval appears in the Pixel chat, and nothing runs until the user allows it

### Requirement: Server desktop permission group

`desktop_screenshot`, `desktop_windows` and `desktop_act` SHALL belong to the **Server desktop** MCP permission group, and no other operation SHALL. Its default policy SHALL be Ask permission. Its Settings row SHALL say that it covers seeing and controlling the server's shared desktop, including every project's windows and signed-in browser pages.

#### Scenario: Default asks

- **WHEN** the Server desktop group has never been changed and an agent in a terminal calls `desktop_screenshot` while the desktop runs
- **THEN** the terminal shows an approval prompt for it, and nothing is captured until the user allows it

#### Scenario: Never allow

- **WHEN** the Server desktop group is Never allow and an agent calls `desktop_act`
- **THEN** the call fails with `permission_denied` and no action runs

#### Scenario: Session grant

- **WHEN** the user answers a `desktop_screenshot` prompt with Allow this session
- **THEN** that terminal's later desktop tool calls run without asking, and another terminal's still ask

#### Scenario: Agent cannot loosen it

- **WHEN** an agent calls `update_settings` to set the Server desktop policy
- **THEN** the call is refused and the policy is unchanged

### Requirement: Desktop approvals describe the call

The approval prompt for a desktop tool SHALL describe what would run: the window or region for a screenshot; the window action, window and geometry for `desktop_windows`; and each action of a `desktop_act` batch in order, with typed text shown in full, its line breaks and tabs named as the keys they press, and every control, invisible or reordering character (such as a bidi override) shown by its code point, so the prompt never reads differently from what is typed. A malformed call SHALL be refused with `bad_request` before anyone is asked, unless the policy is Never allow, which refuses with `permission_denied`.

#### Scenario: Batch in the prompt

- **WHEN** an agent calls `desktop_act` with a click at 100,200 and a `type` of `hunter2\n` under Ask permission
- **THEN** the prompt lists the click with its coordinates and the typed text with the newline named as Enter

#### Scenario: Hidden characters are named

- **WHEN** an agent's `type` text contains a right-to-left override
- **THEN** the prompt shows it as `[U+202E]` and the text around it in typed order

#### Scenario: Malformed batch never asks

- **WHEN** an agent calls `desktop_act` with an empty `actions` list under Ask permission
- **THEN** the call fails with `bad_request` and no approval is requested

### Requirement: Bot executions do not get the server desktop tools

A bot execution's Terminay MCP calls SHALL be refused `desktop_screenshot`, `desktop_windows` and `desktop_act` with `unsupported_op`, before the desktop's state is consulted and before the permission policy, and its `get_mcp_capabilities` SHALL report them unavailable whatever the desktop's state. A bot drives its own desktop with its own desktop tools. The desktop tools SHALL NOT be among the operations a bot's chat records.

#### Scenario: Bot calls a desktop tool

- **WHEN** a bot execution calls `desktop_screenshot` through its Terminay MCP relay while the server desktop runs
- **THEN** the call fails with `unsupported_op` and nothing is captured

#### Scenario: Bot learns nothing of the desktop's state

- **WHEN** a bot execution calls `desktop_act` while the server desktop is off, and again while it runs
- **THEN** both calls fail with the same `unsupported_op` message

### Requirement: Desktop tools act without a listener

The server SHALL perform each desktop tool call by running the bot desktop's control program once, as the server account, with the system Python in isolated mode, an environment holding only the display, its authority cookie and a fixed search path, and the request on its input. No desktop tool SHALL open a network or socket listener. The display's address and cookie SHALL NOT be returned to the agent, including inside an error message from the program. The program SHALL ship with the desktop session files.

#### Scenario: A call leaves nothing listening

- **WHEN** an agent's `desktop_act` call completes
- **THEN** the control program has exited, and no listener was opened for it

### Requirement: Desktop setup installs the control programs

Server desktop setup SHALL install `xdotool` and `wmctrl` with the desktop's other packages, and SHALL treat them as missing when they are absent on a host whose desktop is otherwise installed, as it does the browsers. The desktop SHALL run without them, so their absence SHALL NOT make the desktop need setup. Screenshots SHALL be read from the display through libX11, which the desktop already installs, so setup SHALL NOT install `x11-apps`: it needs `man-db`, whose timer setup must not enable.

#### Scenario: Fresh setup

- **WHEN** the user sets up the server desktop on a host without it
- **THEN** setup installs `xdotool` and `wmctrl` with the desktop packages
- **AND** it installs neither `x11-apps` nor `man-db`, and enables no unit

#### Scenario: Re-running setup on an earlier desktop

- **WHEN** the desktop was installed before these packages were part of setup and the user runs the desktop install command again
- **THEN** it installs the missing control packages instead of reporting that everything is installed
