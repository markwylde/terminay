## ADDED Requirements

### Requirement: Sessions are read in bounded pages at any history size

A bot's Sessions tab and its recent sessions SHALL work for any number of
retained sessions. The server SHALL answer a session list in pages of at most
200 rows and 512 KiB, in the Sessions tab's order, each naming where the next
starts. Pages SHALL neither repeat nor skip a session that did not change group
between them, and a session changing while a page is read SHALL NOT fail the
read. The Sessions tab SHALL load the next page as the user scrolls toward the
end of the loaded rows, and filters and search SHALL apply on the server to the
whole history.

#### Scenario: A long history lists while a session streams

- **WHEN** a bot has 5,000 retained sessions and one of them is running and
  streaming updates, and the user opens its Sessions tab
- **THEN** the first page lists the running session first and the newest ended
  sessions after it, and the list shows without an error

#### Scenario: Scrolling loads older sessions

- **WHEN** the user scrolls to the end of the loaded rows
- **THEN** the next page of older sessions is appended in order, with no
  session repeated or missing

#### Scenario: Search finds an old session

- **WHEN** the user searches for text that appears only in the transcript of
  the oldest retained session
- **THEN** the list shows that session

### Requirement: Session reads cost what they return

Listing, filtering and searching sessions, and server startup, SHALL cost what
the requested page and the bot's unfinished sessions cost, not what the bot's
whole history costs. The server SHALL hold in memory only unfinished and
recently read sessions, and SHALL read an ended session from disk when asked
for it. The Sessions tab's live re-read SHALL re-read only the rows it has
loaded, up to 200.

#### Scenario: Startup does not read the history

- **WHEN** a server whose bot has 5,000 ended sessions restarts
- **THEN** it does not read their transcripts, and opening one of them reads it
  from disk and shows its whole transcript

#### Scenario: An older client on a newer server

- **WHEN** a client that does not support paged session lists asks for a bot's
  sessions
- **THEN** the server answers with at most the newest 200 matching sessions,
  without their runner output and context
