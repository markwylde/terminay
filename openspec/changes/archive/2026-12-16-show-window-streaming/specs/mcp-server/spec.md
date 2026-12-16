## ADDED Requirements

### Requirement: App window tools take content of any size

Terminay SHALL expose three tools that act on the calling terminal's app windows. `show_window` SHALL take a title of at most 80 characters and an HTML document of any size, open an agent-authored window in the calling terminal, and return the new window's opaque handle; given the handle of an existing agent-authored window of the calling terminal, it SHALL replace that window's title and content in place and restore it. `show_window` SHALL return as soon as the server has created or replaced the window, and SHALL NOT wait for any client to fetch, load or show its content. `close_window` SHALL close one window of the calling terminal by handle. `list_windows` SHALL return the calling terminal's windows with handle, title, source, and open or minimised state. A window handle SHALL be valid only for the terminal that owns the window.

The tools' descriptions SHALL tell the agent that the HTML may use inline and `https` resources, that a document and its data have no size limit, and that the document may send a message back through the provided script interface.

#### Scenario: Hello world

- **WHEN** an agent calls `show_window` with the title "Hello" and an HTML document containing a heading
- **THEN** a window titled "Hello" opens in the calling terminal showing the heading, and the call returns its handle

#### Scenario: Updating a window

- **WHEN** an agent calls `show_window` with the handle of a window it opened and new HTML
- **THEN** the same window shows the new content and no second window is created

#### Scenario: A document of several megabytes

- **WHEN** an agent calls `show_window` with a 3 MB HTML document that inlines an image as a `data:` URI
- **THEN** a window opens with that document unchanged, and the call returns its handle

#### Scenario: Replacing a window with a large document

- **WHEN** an agent calls `show_window` with the handle of a window it opened, a 3 MB document and 256 KiB of data
- **THEN** the same window holds the new document and data

#### Scenario: No client is fetching the window

- **WHEN** an agent calls `show_window` with a large document while no client is connected to fetch it
- **THEN** the call returns the window's handle once the window exists, without waiting for any client

#### Scenario: Handle from another terminal

- **WHEN** an agent calls `close_window` with a handle that belongs to another terminal
- **THEN** the call fails as not found and no window closes

#### Scenario: Listing windows

- **WHEN** an agent calls `list_windows` in a terminal with one agent-authored window and one MCP App window
- **THEN** it receives both, each with its handle, title, source, and state

### Requirement: show_window loads a document of any size from a file and carries data

`show_window` SHALL take its HTML document either inline as `html` or as `html_file`, the absolute path of a file, and SHALL refuse a call that gives both or neither. For `html_file` the stdio adapter SHALL read the file itself, in the agent's own process tree and with the agent's own filesystem authority, from the file it opened and checked, and SHALL send its contents as the document; the path SHALL NEVER be sent to, or opened by, the Terminay Server. The adapter SHALL read only a regular file, of any size, that is valid UTF-8, and SHALL otherwise fail the call with a bounded error that names the reason and not the file's contents. The contents of the file SHALL NEVER appear in the tool's result.

`show_window` SHALL also take an optional `data`, a JSON value of any size, stored on the window record for the view to read. Replacing a window's content SHALL replace its data. The tool's description SHALL tell the agent that a saved document with `data` avoids writing the document out again, and how the document reads the data.

#### Scenario: A saved questionnaire

- **WHEN** an agent calls `show_window` with a title, `html_file` naming a saved questionnaire document, and `data` holding three questions
- **THEN** a window opens showing that document with those three questions, and the call returns its handle without the document's contents

#### Scenario: A large image page

- **WHEN** an agent calls `show_window` with an `html_file` of about 3 MB that inlines a 2.2 MB PNG
- **THEN** a window opens showing that page, and the call returns its handle

#### Scenario: Large data

- **WHEN** an agent calls `show_window` with a small document and `data` of 256 KiB when serialised
- **THEN** a window opens whose document reads that whole value as its data

#### Scenario: Both html and html_file

- **WHEN** an agent calls `show_window` with both `html` and `html_file`
- **THEN** the call fails with a bounded error and no window is created

#### Scenario: File missing

- **WHEN** an agent calls `show_window` with an `html_file` that does not exist
- **THEN** the call fails with a not-found error and no window is created

#### Scenario: Not a regular file

- **WHEN** an agent calls `show_window` with an `html_file` that names a directory, a device, or a named pipe
- **THEN** the call fails with a bounded error, nothing is read from it, and no window is created

#### Scenario: Not UTF-8

- **WHEN** an agent calls `show_window` with an `html_file` that is not valid UTF-8
- **THEN** the call fails with a bounded error that does not contain the file's contents, and no window is created

#### Scenario: The server never sees the path

- **WHEN** an agent calls `show_window` with `html_file`
- **THEN** the request the adapter sends to the Terminay Server carries the document and no path

### Requirement: show_window sends large content to the server in parts

The stdio adapter SHALL send a document or serialised `data` larger than 256 Ki characters to the Terminay Server as consecutive parts of at most 256 Ki characters, each its own control request through an internal operation that is not offered to the agent as a tool, and SHALL then open or replace the window by naming what it sent. Content that fits in one part SHALL travel in the `show_window` request itself.

#### Scenario: A document sent in parts

- **WHEN** an agent calls `show_window` with a 3 MB document
- **THEN** the adapter sends it as parts of at most 256 Ki characters, each in its own control request, and the window shows the whole document unchanged

#### Scenario: Small content travels inline

- **WHEN** an agent calls `show_window` with a 2 KiB document and small data
- **THEN** the adapter sends one `show_window` request carrying both, and no parts

#### Scenario: Large data sent in parts

- **WHEN** an agent calls `show_window` with data that serialises to 1 MiB
- **THEN** the data is sent in parts and the document reads the whole value

### Requirement: Parts of a window's content belong to one terminal

Parts SHALL be accepted only from a capability with a calling terminal, and only from one whose App windows permission is not Never allow; sending a part SHALL NOT ask the user anything, and the `show_window` request that uses the parts SHALL be subject to the App windows permission as any other. Parts SHALL be usable only by a `show_window` request from the same terminal in the same project, SHALL be used at most once, and a part SHALL be appended only to parts its own terminal sent. Parts that no request uses SHALL be discarded 60 seconds after their terminal last sent a part, except while a `show_window` request naming them waits for the user's approval; such parts SHALL take no further part. A terminal SHALL hold at most four sets of parts: past that its oldest set no request waits on SHALL be discarded, and when every set is in use the new part SHALL be refused with `limit_exceeded`. What one terminal and the whole server keep waiting SHALL be bounded, and a part past either bound SHALL be refused with `limit_exceeded`. Sending a part SHALL NOT consume model context a window left for the agent.

#### Scenario: Parts waiting on approval

- **WHEN** a `show_window` request naming a set of parts waits for the user's approval, and its terminal sends more parts to that set and starts four more sets
- **THEN** the added parts are refused, the set is kept, and the window the user approves shows exactly what they were asked about

#### Scenario: Too much waiting

- **WHEN** a terminal sends parts past what it may keep waiting
- **THEN** the part is refused with `limit_exceeded` and the parts already kept are unchanged

#### Scenario: No calling terminal

- **WHEN** a chat's capability sends a part
- **THEN** it fails as unsupported and nothing is kept

#### Scenario: Never allow

- **WHEN** a terminal whose App windows permission is Never allow sends a part
- **THEN** it fails as permission denied and nothing is kept

#### Scenario: Parts from another terminal

- **WHEN** a `show_window` request, or a further part, names parts sent from a different terminal's capability
- **THEN** it fails as not found and no window is created

#### Scenario: Parts used twice

- **WHEN** a second `show_window` request names parts an earlier request already used
- **THEN** it fails as not found

#### Scenario: Abandoned parts

- **WHEN** parts are sent and no `show_window` request uses them for 60 seconds
- **THEN** the server discards them

#### Scenario: Approval takes longer than a minute

- **WHEN** App windows is Ask permission and the user approves a `show_window` request naming parts two minutes after it was made
- **THEN** the window opens with the whole document

#### Scenario: Data that is not JSON

- **WHEN** a `show_window` request names data parts that do not join into valid JSON
- **THEN** it fails with a bounded error and no window is created

#### Scenario: Model context survives sending parts

- **WHEN** a window left model context for the agent and the agent then shows a large document
- **THEN** the context is attached to the `show_window` result, not lost on a part

## REMOVED Requirements

### Requirement: App window tools

**Reason**: Its 512 KiB document bound is gone (#1290); the requirement is restated without it, and with the call never waiting on a client, as "App window tools take content of any size".
**Migration**: None for agents: every document that was accepted still is. Tests tagged with the old title are retagged to the new one.

### Requirement: show_window loads a document from a file and carries data

**Reason**: Its 512 KiB file and 64 KiB data bounds are gone (#1290); the requirement is restated without them as "show_window loads a document of any size from a file and carries data".
**Migration**: None for agents. Tests tagged with the old title are retagged to the new one.
