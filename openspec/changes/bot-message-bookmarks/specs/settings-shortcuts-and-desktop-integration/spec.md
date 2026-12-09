## ADDED Requirements

### Requirement: Command Bar finds bookmarks

Besides the places Command Bar contents lists, the Command Bar SHALL search the bookmarks of the bots of every attached connection that keeps bookmarks (bot-bookmarks). Bookmarks SHALL be places of their own kind, shown in a group titled **Bookmarks** after Bots and before Automations. A bookmark SHALL match on its name and its excerpt, with the same matching, ranking and bound as other places, and an empty search SHALL return no bookmarks. Each result SHALL be titled as the bookmark is titled, and its detail SHALL name the bot and say whether it is a thread; with more than one connection attached it SHALL also name the server. Choosing a bookmark SHALL close the Command Bar and open the bookmark (bot-bookmarks, Opening a bookmark).

#### Scenario: Find a bookmark by name

- **WHEN** the user types "cache" into the Command Bar and a bookmark is named "Cache bug"
- **THEN** it is listed under Bookmarks, after Bots and before Automations, with its bot named as its detail

#### Scenario: Find an unnamed bookmark by excerpt

- **WHEN** the user types a word from an unnamed bookmark's message
- **THEN** the bookmark is listed under Bookmarks, titled with its excerpt

#### Scenario: Open a bookmark from the Command Bar

- **WHEN** a project is in front and the user chooses a bookmark of a thread reply
- **THEN** the Command Bar closes, Home is selected, the bot's tab is in front, and the reply is highlighted in its open thread

#### Scenario: Empty search

- **WHEN** the user opens the Command Bar without typing
- **THEN** no bookmarks are listed
