## ADDED Requirements

### Requirement: show_window offers the Terminay window

`show_window`'s description SHALL call what it opens a Terminay window, SHALL say to use it when the user asks to see something in a Terminay window and to show the user a file, an image or a preview, SHALL say that a local image is shown by embedding it in the document as a `data:` URI, and SHALL say it opens from a terminal. The descriptions of `close_window` and `list_windows` SHALL describe their subject as the Terminay windows that `show_window` or an MCP App opens.

#### Scenario: Show an image in a Terminay window

- **WHEN** an agent reads `show_window`'s description to show the user a PNG on disk "in a Terminay window"
- **THEN** it reads that `show_window` opens a Terminay window, that it shows files, images and previews, and that the image goes into the document as a `data:` URI

#### Scenario: Closing and listing Terminay windows

- **WHEN** an agent reads the descriptions of `close_window` and `list_windows`
- **THEN** each describes the Terminay windows that `show_window` or an MCP App opens

### Requirement: Terminay's other tools point to show_window

Among Terminay's own MCP tools, `open_file`'s description SHALL say it opens a viewer tab and SHALL name `show_window` for a floating preview. Each workspace window tool's description SHALL say a workspace window is a group of projects, not a Terminay window, and SHALL name `show_window`. No other Terminay tool's description SHALL use the phrase "Terminay window" except to say what is not one; a tool acting on the screen the agent talks from SHALL call it the Terminay view.

#### Scenario: open_file points to show_window

- **WHEN** an agent reads `open_file`'s description
- **THEN** it says the file opens in a viewer tab and names `show_window` for a floating preview

#### Scenario: Workspace windows are something else

- **WHEN** an agent reads the description of `list_workspace_windows`, `open_workspace_window`, `rename_workspace_window` or `close_workspace_window`
- **THEN** it says a workspace window is a group of projects, not a Terminay window, and names `show_window`

#### Scenario: The view tools name the Terminay view

- **WHEN** an agent lists Terminay's own MCP tools
- **THEN** `open_terminal`, `focus_terminal`, `split_terminal` and the view tools such as `get_layout` call the screen they act on the Terminay view, and no tool other than `show_window`, `close_window` and `list_windows` calls anything a Terminay window
