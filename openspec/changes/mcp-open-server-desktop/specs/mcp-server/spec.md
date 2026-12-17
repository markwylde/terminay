## MODIFIED Requirements

### Requirement: MCP security and privacy boundaries

Terminay's own MCP tools SHALL expose only the following:

- terminal control;
- the agent's own client's view of projects in scope;
- whether the server desktop is running, through `open_desktop`;
- the running server desktop's screen, windows and input, through the server desktop tools under their own permission group, to every caller except a bot execution;
- automation management, macros and notifications;
- the calling terminal's app windows;
- for a workspace-reach caller, the app-level control the MCP app control capability defines.

The following SHALL remain outside Terminay's own tool surface, for every caller:

- filesystem create, rename, delete and edit, and root-folder browsing;
- Git and worktree actions;
- the MCP permission policies and the Enable Terminay MCP switch;
- stored credentials;
- recordings and recording settings;
- extension administration, device pairing, server upgrade and Remote Access;
- arbitrary native-window management of the user's own device;
- every other desktop operation: status reads beyond the state, turning the desktop on or off, setup, taking control, the desktop stream and its clipboard.

No tool SHALL let a caller change what it, or any other caller, is permitted to do.

`open_file` SHALL NEVER return file content to the agent. The server checks that the path it names is a readable file and opens it in a viewer tab on the agent's client; a file outside the project root opens through a read-only grant held by that client, never by the agent. The only file whose content the surface reads is the document an agent names for `show_window`, read by the stdio adapter and never by the Terminay Server. Its contents are shown to the user in a window, and SHALL NEVER be returned to the agent. The surface MAY additionally carry the tools of MCP servers the user has connected in Settings. Such a tool SHALL be named with its entry's prefix, SHALL be run by that server and never by Terminay, and SHALL NOT gain any Terminay authority.

Every request SHALL revalidate its capability against canonical terminal, project and window state, and SHALL be evaluated against the MCP permission policy before it is dispatched. Output, parameters, errors, candidate lists, and waits SHALL be bounded to resist memory and context exhaustion. The server SHALL NOT infer authority from current UI focus or renderer ownership. The agent's client only decides where a permitted view change is applied. Installing the MCP entry SHALL NOT enable provider hooks or disclose provider journals. Journal records used for agent status SHALL never be routed through MCP, and MCP calls SHALL never synthesize agent-status lifecycle events.

#### Scenario: Filesystem tool requested

- **WHEN** any agent, including a workspace-reach one, seeks file editing, Git, MCP permission, stored credential, recording, extension, pairing, upgrade, or Remote Access control through Terminay's own tools
- **THEN** no such Terminay tool exists in the surface, and no settings tool reaches it

#### Scenario: Agent names a file it wants to read

- **WHEN** an agent calls `show_window` with `html_file` naming a file that is not an HTML document, such as a private key
- **THEN** the file's text is shown to the user in a window, and neither the tool result nor any later tool result carries it to the agent

#### Scenario: Agent opens a file tab

- **WHEN** an agent calls `open_file` for a file in the project, or for a file outside it
- **THEN** the user sees the file in a viewer tab and the agent receives only the tab id and layout

#### Scenario: Connected server offers a file tool

- **WHEN** a server the user connected offers a tool that reads files
- **THEN** it is listed under that entry's prefix, runs in that server, and holds no Terminay capability

#### Scenario: Authority from UI focus

- **WHEN** a request would be satisfied only by current UI focus or renderer ownership
- **THEN** the server does not infer authority from it

#### Scenario: Agent status via MCP

- **WHEN** MCP calls execute
- **THEN** no journal record is routed through MCP and no agent-status lifecycle event is synthesized

#### Scenario: Automation management requires permission

- **WHEN** an agent calls an automation-management tool
- **THEN** the server evaluates the MCP permission policy for it before any automation changes

#### Scenario: Agent opens the server desktop

- **WHEN** an agent calls `open_desktop`
- **THEN** it receives the tab id, the layout and the desktop's state, and no frame, clipboard content, input or failure detail of the desktop

#### Scenario: Agent reads the server desktop

- **WHEN** an agent in a terminal calls `desktop_screenshot` while the server desktop runs and the user allows it
- **THEN** it receives an image of the desktop, and never the display's address, authority cookie, or the desktop's failure detail
