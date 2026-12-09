## ADDED Requirements

### Requirement: A client searches every bot's messages in one query

Terminay Server SHALL answer `bots.messages.search` for a client with bot authority, and SHALL advertise `bots.messages.search.v1` exactly when it serves bots. The query SHALL carry a search of at most 256 bytes of UTF-8 that is not blank after trimming, an optional limit and an optional cursor. The server SHALL search the logs of every bot it serves, turned on or off, matching the trimmed search case-insensitively anywhere in a message's text.

#### Scenario: Every bot is searched

- **WHEN** bot A and bot B, which is turned off, each have a message containing "Deploy" and a client searches for "deploy"
- **THEN** both messages are returned, each naming its own bot

#### Scenario: A reply matches

- **WHEN** a client searches for "staging" and only a reply in bot A's thread M contains it
- **THEN** the result names bot A, the reply's ID and thread M

#### Scenario: A search that is blank or too long

- **WHEN** a client searches for "   ", or for 257 bytes of text
- **THEN** the server refuses the query as invalid

#### Scenario: Without bot authority

- **WHEN** a read-scoped client, a project-bound client, an MCP principal or a bot execution sends `bots.messages.search`
- **THEN** the server refuses it as forbidden

#### Scenario: A server without bots

- **WHEN** a server that serves no bots says hello
- **THEN** it does not advertise `bots.messages.search.v1`

### Requirement: A message search returns posts only

A message search SHALL NOT return action entries, deleted messages, or messages removed by Clear chat. A bot whose log cannot be read SHALL be left out of the results rather than failing the search, and searching SHALL NOT create a log for a bot that has none.

#### Scenario: Actions and deleted messages are not found

- **WHEN** a client searches for text that appears only in a recorded Terminay action, a deleted message, and a message removed by Clear chat
- **THEN** no result is returned

#### Scenario: One unreadable log

- **WHEN** one bot's log cannot be read and another bot has a matching message
- **THEN** the other bot's message is returned

### Requirement: A message search result is a bounded snippet

Each result SHALL carry the bot's ID, the message's ID, its author, the bot that posted it where that is another bot, its creation time, and its thread ID or none. It SHALL carry a snippet of at most 160 UTF-16 code units, with whitespace collapsed, taken around the first match and marked with an ellipsis where it was cut, never splitting a character, together with the match's start and length within the snippet. A result SHALL NOT carry the message's full text or its attachments.

#### Scenario: A long message gives a short snippet

- **WHEN** the match is 3,000 characters into a 6,000-character message
- **THEN** the result's snippet is at most 160 code units, starts and ends with an ellipsis, contains the match at the reported start and length, and the full text is not returned

#### Scenario: Another bot's post

- **WHEN** bot B posted the matching message in bot A's chat
- **THEN** the result names bot A as the bot and bot B as the author bot

### Requirement: A message search pages newest first

Results SHALL be ordered newest first by creation time, then by bot ID ascending, then by log sequence descending. A page SHALL default to 10 results, SHALL hold at most 25, and SHALL stay within the message-list response-size bound. A page that leaves matches out SHALL say so and SHALL return an opaque cursor for the next page.

#### Scenario: Too many asked for

- **WHEN** a client asks for 26 results
- **THEN** the server refuses the query as invalid

### Requirement: Message search cursors hold a snapshot of one search

Messages posted after a search's first page SHALL NOT appear on, or shift, its later pages. The server SHALL refuse a malformed or forged cursor as invalid, and a cursor from another search as a conflict. A cursor SHALL NOT outlive the server process.

#### Scenario: Paging a search

- **WHEN** 30 messages match, a client reads the first page, a new matching message is posted, and the client reads on with each returned cursor
- **THEN** the first page holds 10 results and says more exist, the later pages continue without repeating a result, and the new message is on none of them

#### Scenario: A cursor from another search

- **WHEN** a client sends the cursor from a search for "deploy" with a search for "staging"
- **THEN** the server refuses the query as a conflict
