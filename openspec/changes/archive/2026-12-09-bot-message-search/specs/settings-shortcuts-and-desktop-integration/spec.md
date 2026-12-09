## ADDED Requirements

### Requirement: The Command Bar finds bot messages

Besides its commands and places, the Command Bar SHALL search bot messages once the trimmed text holds two or more characters and at most 256 bytes, over a project, over Home, and in a window with no project. Matches SHALL be listed under **Messages**, a group after every place group, so commands and places always rank above messages.

#### Scenario: Finding a message

- **WHEN** a user types "rollback" into the Command Bar and a bot's message contains it
- **THEN** the message is listed under **Messages**, after every command and place

#### Scenario: Too short to search

- **WHEN** a user types one character, or two spaces, into the Command Bar
- **THEN** no message search is sent and no **Messages** group is shown

#### Scenario: Over Home

- **WHEN** a user searches from the Command Bar while Home is in front
- **THEN** bot messages are listed under **Messages** as over a project

### Requirement: Each server searches its own bots' messages

The Command Bar SHALL search every attached connection that advertises `bots.messages.search.v1` through that server's own search, and SHALL never read a bot's history to search it. A connection without the capability SHALL add no messages and no error.

#### Scenario: An older server

- **WHEN** an attached server does not advertise `bots.messages.search.v1`
- **THEN** no message search is sent to it and no error is shown for it

#### Scenario: A browser client

- **WHEN** a user searches from the Command Bar of a browser client paired with a server
- **THEN** the messages are found through that server's search as on Desktop

### Requirement: The Command Bar searches messages as typing pauses

The Command Bar SHALL search messages after typing pauses and SHALL show only results for the latest text. While a search is outstanding and nothing else matches, it SHALL say it is searching messages rather than that nothing matches.

#### Scenario: Only messages match

- **WHEN** a user types text that matches no command or place and the message search has not answered yet
- **THEN** the Command Bar says it is searching messages, and lists the matches when they arrive

#### Scenario: Typing on

- **WHEN** a user types "roll" and then "rollback" before the first search answers
- **THEN** only the results for "rollback" are listed

### Requirement: A message result says where it is

Each message result SHALL show its snippet with the matched text highlighted, and a detail of who wrote it and where: **You in** the bot's name for the user's message, the bot's name for the bot's own message, and the other bot's name **in** the bot's name for another bot's post. The detail SHALL go on to say when it was posted, as Terminay writes a time, **In a thread** for a reply, and, with more than one connection attached, the server.

#### Scenario: A reply the user wrote

- **WHEN** a result is the user's reply in a thread of bot Ada, posted three hours ago
- **THEN** its detail reads "You in Ada · 3h · In a thread"

#### Scenario: Two servers attached

- **WHEN** two connections are attached and a result is bot Ada's own message on the server named Studio
- **THEN** its detail names Ada, when it was posted, and Studio

### Requirement: More messages and failed searches

A server's results SHALL be one page until **More messages** is chosen, which SHALL add that server's next page and leave the Command Bar open. When the server refuses the cursor, the Command Bar SHALL search that server again from the start. When a server's search fails, the group SHALL hold a row saying messages could not be searched on that server, the other servers' results SHALL stay listed, and choosing the row SHALL search that server again.

#### Scenario: More results

- **WHEN** a search has more matches than one page and the user chooses **More messages**
- **THEN** the next page is added to the **Messages** group and the Command Bar stays open

#### Scenario: A server cannot search

- **WHEN** the message search fails on one attached server
- **THEN** the **Messages** group holds a row saying messages could not be searched on that server, the other servers' results are still listed, and choosing the row searches again

### Requirement: Opening a message result reveals it

Choosing a message SHALL close the Command Bar, select Home, and bring that bot's chat tab to the front, opening it if needed. A top-level message SHALL be scrolled into view and highlighted, loading older history until it is found. A reply SHALL open its thread beside Chat and be scrolled into view and highlighted there, loading older replies until it is found. Choosing the same message again SHALL reveal it again. A message that no longer exists SHALL say so in the chat.

#### Scenario: Opening a top-level message

- **WHEN** a user chooses a top-level message result while a project is in front
- **THEN** the Command Bar closes, Home is selected, that bot's chat tab is in front, and the message is scrolled into view and highlighted

#### Scenario: Opening a reply

- **WHEN** a user chooses a result that is a reply in a thread
- **THEN** that bot's chat tab is in front, the reply's thread is open, and the reply is scrolled into view and highlighted in the thread

#### Scenario: Opening it again

- **WHEN** a user chooses the same message result a second time
- **THEN** the message is scrolled into view and highlighted again
