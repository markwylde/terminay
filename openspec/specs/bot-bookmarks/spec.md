# bot-bookmarks Specification

## Purpose

A user can bookmark any bot message or thread, optionally naming it, and find it again from the bot's Bookmarks, the Command Bar and Home. Bookmarks are kept by the bot's server, shared by every device attached to it, and opening one goes straight to the message.

## Requirements

### Requirement: What can be bookmarked

The user SHALL be able to bookmark any chat post in a bot's message log, whether the user, the bot or a guest bot wrote it, and whether it is a top-level message or a thread reply. Action entries SHALL NOT be bookmarkable. A message SHALL have at most one bookmark.

#### Scenario: Bookmark a bot reply

- **WHEN** the user bookmarks a bot's top-level post
- **THEN** that post has a bookmark and the bot's Bookmarks list shows it

#### Scenario: Bookmark a thread reply

- **WHEN** the user bookmarks a reply in a thread
- **THEN** the reply has a bookmark, and the root does not

#### Scenario: Bookmark a guest bot's post

- **WHEN** in Bird's Chat the user bookmarks a post Owl wrote
- **THEN** the bookmark is in Bird's Bookmarks list and names Owl as its author

#### Scenario: Action entries

- **WHEN** the user opens the menu of a Terminay action row
- **THEN** no bookmark item is offered

### Requirement: Thread bookmarks

A bookmark on a top-level message SHALL be a bookmark of its thread while that message has replies. It SHALL be listed as a thread from the first reply on, and no longer once its last reply is deleted. Opening a thread bookmark SHALL open the thread.

#### Scenario: Bookmark a thread

- **WHEN** the user bookmarks a root that has three replies
- **THEN** the bookmark is listed as a thread

#### Scenario: A bookmarked message gains a reply

- **WHEN** a bookmarked top-level message without replies gets its first reply
- **THEN** the bookmark is listed as a thread in every list without reloading

### Requirement: Bookmark names

A bookmark SHALL have an optional name. The server SHALL normalise a name before checking it:

- every run of whitespace, line breaks included, becomes one space;
- the ends are trimmed.

The normalised name SHALL be at most 80 characters, counted as Unicode code points. A longer name SHALL be refused, not cut. An empty name SHALL leave the bookmark unnamed.

Renaming SHALL replace the name and SHALL keep when the bookmark was made, so its place in lists does not change. Renaming to an empty name SHALL make the bookmark unnamed. Bookmarking a message that already has a bookmark SHALL rename it, never add a second one.

#### Scenario: Named bookmark

- **WHEN** the user bookmarks a message with the name "  Cache\nbug "
- **THEN** the bookmark is named "Cache bug"

#### Scenario: Name too long

- **WHEN** the user saves a name of 81 characters
- **THEN** the server refuses it, the bookmark is unchanged, and the dialog says the name is too long

#### Scenario: Clear a name

- **WHEN** the user renames the bookmark "Cache bug" to an empty name
- **THEN** the bookmark is unnamed and stays where it was in the list

### Requirement: Bookmark excerpts and titles

Every bookmark SHALL carry an excerpt of its message's current text, taken by the server. The excerpt SHALL have its whitespace collapsed. It SHALL be cut to at most 140 code points, never inside a code point, ending with `…` when cut. For a message with no text, the excerpt SHALL be the attachment wording a notification uses, such as "Sent an image".

Editing a bookmarked message SHALL update its excerpt in every list without reloading and keep the bookmark. Wherever a bookmark is shown:

- an unnamed bookmark SHALL be titled with its excerpt;
- a named bookmark SHALL be titled with its name; in a bot's Bookmarks list it SHALL also show its excerpt beneath it, while the Command Bar and the Bookmarks widget show their own detail line under the title.

#### Scenario: Unnamed bookmark

- **WHEN** the user bookmarks the post "Build failed on arm64 because the cache key ignores the platform" without a name
- **THEN** the bookmark is titled with that text

#### Scenario: Long message

- **WHEN** the user bookmarks a message of 400 characters without a name
- **THEN** the bookmark is titled with its first 139 characters followed by "…"

#### Scenario: Image only

- **WHEN** the user bookmarks a message that holds only an image
- **THEN** its excerpt is "Sent an image"

#### Scenario: Edited message

- **WHEN** the user edits a bookmarked message's text while the Bookmarks list is shown
- **THEN** the bookmark stays and its excerpt shows the new text without reloading

### Requirement: Bookmarks are kept by the server

Bookmarks SHALL be kept by the Terminay Server that owns the bot, per bot, in durable storage beside that bot's message log. They SHALL survive a server restart, and every client attached to the server SHALL see the same bookmarks. Each bookmark SHALL record:

- its bot;
- its message;
- the message's thread root when the message is a reply;
- its name;
- when it was made;
- when it was last changed.

A bot SHALL hold at most 500 bookmarks. Making a 501st SHALL be refused with a message saying so; renaming one of the 500 SHALL still work. A change to a bot's bookmarks SHALL reach every attached client without reloading.

#### Scenario: Survives a restart

- **WHEN** the user bookmarks a message and the server restarts
- **THEN** the bookmark is still there, with its name

#### Scenario: Another client

- **WHEN** the user bookmarks a message on Desktop while a remote browser client shows the same bot's Chat
- **THEN** the browser shows the message as bookmarked without reloading

#### Scenario: Limit

- **WHEN** a bot holds 500 bookmarks and the user bookmarks another message
- **THEN** the bookmark is refused and the user is told the bot has reached 500 bookmarks

#### Scenario: Rename at the limit

- **WHEN** a bot holds 500 bookmarks and the user renames one of them
- **THEN** the rename is saved

### Requirement: What removes a bookmark

A bookmark SHALL be removed when:

- its message is deleted;
- its thread root is deleted, which also deletes its replies;
- the bot's message log is cleared;
- the bot is deleted.

The removal SHALL happen in the same durable write that deletes the message or clears the log. No list SHALL show a bookmark whose message is gone.

#### Scenario: Message deleted

- **WHEN** the user deletes a bookmarked message
- **THEN** its bookmark leaves the Bookmarks list, the Command Bar and the Bookmarks widget

#### Scenario: Thread root deleted

- **WHEN** the user deletes a root whose thread holds a bookmarked reply
- **THEN** the reply's bookmark is removed too

#### Scenario: Log cleared

- **WHEN** the user clears a bot's history
- **THEN** the bot has no bookmarks

#### Scenario: Bot deleted

- **WHEN** the user deletes a bot that has bookmarks
- **THEN** none of its bookmarks are listed anywhere

### Requirement: Bookmarks stay behind bot authority

Reading and changing bookmarks SHALL require the authority that reading and changing a bot's messages as the user requires. Bot executions, the bots' runtime tools, MCP clients and scoped claims SHALL be refused. Bookmarks SHALL NOT appear in a bot's briefings, in its runtime events, or in any message a bot can read.

The server SHALL refuse, changing nothing:

- a request that names a bot it does not hold;
- making or renaming a bookmark for a message it does not hold;
- making or renaming a bookmark for an action entry.

Removing a bookmark that does not exist SHALL change nothing and succeed.

#### Scenario: A bot cannot read bookmarks

- **WHEN** a bot execution calls the bookmark list operation
- **THEN** the call is refused

#### Scenario: Bookmark a missing message

- **WHEN** a client asks to bookmark a message the bot's log does not hold
- **THEN** the request is refused and the bot's bookmarks are unchanged

### Requirement: Clients offer bookmarks only where the server keeps them

A server that keeps bookmarks SHALL advertise the `bots.bookmarks.v1` capability. For a connection that does not advertise it, a client SHALL offer none of the following for that connection's bots:

- bookmark items;
- the bookmark mark;
- the Bookmarks shortcut;
- the Bookmarks place;
- bookmark results in the Command Bar.

#### Scenario: A server without bookmarks

- **WHEN** the window is attached to a server that does not advertise `bots.bookmarks.v1`
- **THEN** that server's bots offer no bookmark items, no Bookmarks shortcut, no Bookmarks place and no bookmark results

### Requirement: Bookmarking from the message menu

The message menu of a message that can be bookmarked SHALL offer **Bookmark…** directly before Edit message. For a message that has a bookmark it SHALL instead offer **Rename bookmark…** and then **Remove bookmark**, in the same place. This SHALL hold in Chat and in the thread panel.

Bookmark… SHALL open a dialog titled "Bookmark message". It SHALL hold one optional Name field, empty and focused, whose placeholder is the message's excerpt, followed by Cancel and **Bookmark**, in that order. Rename bookmark… SHALL open the same dialog titled "Rename bookmark", with the current name filled in and **Save** in place of Bookmark.

Pressing Enter in the field SHALL do what the last button does. Cancel and Escape SHALL close only the dialog and change nothing. A refused change SHALL keep the dialog open and say why.

Remove bookmark SHALL ask nothing: the bookmark and its mark leave the view at once and a toast offers Undo for 10 seconds. The bookmark SHALL be removed on the server only when the toast goes. Undo SHALL put it back unchanged. A refused removal SHALL put it back and say why.

#### Scenario: Bookmark with a name

- **WHEN** the user chooses Bookmark… on a message, types "Cache bug" and presses Enter
- **THEN** the dialog closes and the message is bookmarked as "Cache bug"

#### Scenario: Bookmark without a name

- **WHEN** the user chooses Bookmark… and presses Bookmark with the field empty
- **THEN** the message is bookmarked without a name

#### Scenario: Menu of a bookmarked message

- **WHEN** the user opens the menu of a bookmarked top-level message in Chat
- **THEN** the menu reads Quote, Reply in thread, Rename bookmark…, Remove bookmark, Edit message, then Delete message

#### Scenario: Escape over the thread panel

- **WHEN** the bookmark dialog is open over an open thread panel and the user presses Escape
- **THEN** the dialog closes and the thread panel stays open

#### Scenario: Undo a removal

- **WHEN** the user chooses Remove bookmark and then Undo
- **THEN** the bookmark is back unchanged, with its name and its place in the list

### Requirement: Bookmarked messages are marked

In Chat and in the thread panel, a bookmarked message SHALL show a bookmark mark in its header line, after its time. The mark's accessible name SHALL be "Bookmarked" for an unnamed bookmark, or "Bookmarked: " followed by the name for a named one, and hovering it SHALL show the same text. The mark SHALL appear and go as bookmarks change, without reloading.

#### Scenario: Mark appears

- **WHEN** the user bookmarks a message as "Cache bug"
- **THEN** the message shows the bookmark mark, named "Bookmarked: Cache bug"

#### Scenario: Mark goes

- **WHEN** the user removes that bookmark
- **THEN** the mark is no longer shown

### Requirement: A bot's Bookmarks list

The bot settings tab's Bookmarks place SHALL list the bot's bookmarks in a card, most recently made first. Each row SHALL show:

- the bookmark's title;
- the excerpt, when the bookmark is named;
- whether it is a thread;
- who wrote the message;
- when the bookmark was made.

Activating a row SHALL open the bookmark. Each row SHALL have a More menu offering Rename bookmark… and Remove bookmark, which behave as they do in the message menu. With no bookmarks, the card SHALL say "No bookmarks yet." and that a message is bookmarked from its menu.

#### Scenario: Listing

- **WHEN** a bot has an unnamed bookmark on its post and, made later, a bookmark named "Cache bug" on a thread
- **THEN** the Bookmarks place lists "Cache bug", marked as a thread, above the unnamed one

#### Scenario: Remove from the list

- **WHEN** the user chooses Remove bookmark from a row's More menu
- **THEN** the row leaves the list and the message's bookmark mark goes

#### Scenario: Empty

- **WHEN** a bot has no bookmarks
- **THEN** the Bookmarks place says "No bookmarks yet."

### Requirement: Opening a bookmark

Opening a bookmark from any place SHALL select Home, bring the bot's tab forward, opening it if it is not open, and go to the message, as follows:

- **A top-level message:** it is scrolled into view, with older history loaded as needed, and highlighted.
- **A thread bookmark:** the same, and its thread panel is also opened.
- **A reply:** its thread panel is opened, older replies are loaded as needed, and the reply is scrolled into view there and highlighted.

When the bot is gone by the time the bookmark is opened, nothing SHALL happen. When the bot is there but the message is gone, the bot's tab SHALL come forward and show "That message no longer exists." Opening the same bookmark again SHALL go to it again.

#### Scenario: Open a top-level message

- **WHEN** the user opens a bookmark of a message 300 messages back
- **THEN** the bot's tab is in front with that message in view and highlighted

#### Scenario: Open a reply

- **WHEN** the user opens a bookmark of a reply that 60 later replies follow
- **THEN** the reply's thread panel is open with the reply in view and highlighted

#### Scenario: Open a thread

- **WHEN** the user opens a thread bookmark
- **THEN** the root is in view and highlighted and its thread panel is open

#### Scenario: Message gone

- **WHEN** the user opens a bookmark whose message was deleted on another device after the list was shown
- **THEN** the bot's tab comes forward and says "That message no longer exists."
