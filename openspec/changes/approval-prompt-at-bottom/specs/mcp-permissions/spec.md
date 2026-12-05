## MODIFIED Requirements

### Requirement: Inline approval prompt

An operation whose group is Ask Permission, with no session grant covering it, SHALL create a pending approval on the server and wait for a decision, unless the calling capability is a bot execution's (see Bot execution callers do not prompt). When the calling capability is a terminal's, each client that shows the calling terminal SHALL present the pending approval inline with that terminal's pane, at the bottom of the pane directly below the terminal output and the app-window rail, never as a modal, dialog, or separate window. When the calling capability is a chat's, each client that shows that chat SHALL present it as an approval entry in the chat. This applies in the desktop, web, and mobile layouts. The prompt SHALL state:

- the agent: for a terminal caller, the agent detected in the calling terminal where known and "An agent" otherwise; for a chat, the chat's title with its provider;
- for a terminal caller, the calling terminal's display title;
- a plain-words summary of the requested action;
- the full details the operation would apply: for an automation, its name, trigger, action including the complete command or text, and settings; for an edit, which fields change; for a terminal write or command, the target terminal's display title and the complete text.

The prompt SHALL offer **Allow one time**, **Allow this session**, and **Decline**. While a calling terminal is not visible, its tab SHALL show that it needs attention. A chat SHALL show that it needs attention wherever a client lists it.

#### Scenario: Agent adds an automation

- **WHEN** Full Automation Management is Ask Permission and Claude in "Terminal 1" calls `create_automation` for "Email digest" with a schedule of every 10 seconds
- **THEN** Terminal 1's pane shows a prompt such as "Claude in Terminal 1 wants to add the automation 'Email digest', which runs every 10 seconds", with the full command, and the buttons Allow one time, Allow this session, and Decline

#### Scenario: Prompt sits below the terminal output

- **WHEN** a pending approval exists for a terminal and a client shows that terminal's pane
- **THEN** the prompt spans the terminal's width directly below the terminal output, its bottom edge on the bottom of the terminal's area, and the terminal output above it stays visible

#### Scenario: Details open upward

- **WHEN** the user opens the prompt's details
- **THEN** the prompt grows upward from the bottom of the pane and Allow one time, Allow this session and Decline stay visible at its bottom

#### Scenario: Prompt with an app window open

- **WHEN** an app window is open over a terminal and that terminal's agent asks for permission
- **THEN** the prompt sits below the area the app window occupies, and no part of the window covers the prompt or its buttons

#### Scenario: Prompt with a notice showing

- **WHEN** a terminal shows a notice or progress at its bottom, such as a paste in progress, and its agent asks for permission
- **THEN** the notice moves up to sit above the prompt, and neither covers the other

#### Scenario: Prompt on a phone

- **WHEN** a pending approval exists and a user views the calling terminal from a mobile browser
- **THEN** the prompt appears at the bottom of that terminal's view, below its output and above the phone's terminal keys, and can be answered there

#### Scenario: Calling terminal in a background tab

- **WHEN** a pending approval exists for a terminal whose tab is not selected
- **THEN** that tab shows that it needs attention, and selecting it shows the prompt

#### Scenario: A chat runs a command

- **WHEN** Full Terminal Management is Ask Permission and the chat "Pixel" on Claude Code calls `run_command` with `npm test` in the terminal titled "api"
- **THEN** the chat shows a prompt such as "Pixel (Claude Code) wants to run `npm test` in api" with the buttons Allow one time, Allow this session, and Decline, and no terminal pane shows a prompt
