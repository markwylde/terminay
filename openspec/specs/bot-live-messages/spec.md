# bot-live-messages Specification

## Purpose

A bot keeps one message up to date instead of posting each step: it edits its own posts quietly, and a post can carry a widget, a small piece of formatted HTML that shows progress at a glance.

## Requirements

### Requirement: A bot edits its own messages

The runtime tool `chat_edit` SHALL replace the text, the widget, or both, of a message the calling execution's bot posted in its own log, whichever of the bot's executions posted it. It SHALL take the message's ID and current revision, SHALL leave what it is not given unchanged, and SHALL return the new revision. It SHALL refuse a user's message, an action entry, a message another bot posted, a message in another bot's log, and a stale revision, and SHALL change nothing when it refuses. The message SHALL keep its place, thread, replies, author, time of posting and attachments. The new text and widget SHALL be redacted as a post is. An execution that is revoked, or has unread inbox corrections, SHALL be refused as it is for a post.

#### Scenario: A later run updates the message
- **WHEN** one execution posts message M and a later execution of the same bot calls `chat_edit` with M's current revision and new text
- **THEN** M shows the new text in the same place, with its thread and replies unchanged

#### Scenario: Stale revision
- **WHEN** an execution edits M with a revision another execution has already replaced
- **THEN** the edit is refused as a conflict and M keeps the other execution's text

#### Scenario: Not the bot's own post
- **WHEN** an execution calls `chat_edit` on a user's message, on an action entry, or on a message a guest bot posted
- **THEN** it is refused and the message is unchanged

#### Scenario: A token in an edit
- **WHEN** an edit's text and widget contain the bot's injected token
- **THEN** the stored text and widget show `[redacted]` in its place

### Requirement: Repeating an edit is safe

An edit that would leave the message exactly as it is SHALL succeed, return the current revision and record no change, whatever revision it names.

#### Scenario: Retried edit
- **WHEN** an edit succeeds, its answer is lost, and the execution sends the same edit again with the old revision
- **THEN** it succeeds with the current revision, and the message's revision has increased only once

### Requirement: A bot's edit is quiet

A bot's edit SHALL NOT raise a notification, raise an unread count, move or add an unread mark, or start an execution. Open clients SHALL show the edited message without reloading Chat.

#### Scenario: Editing a message that was read
- **WHEN** every post of Bird's is acknowledged and Bird edits one of them
- **THEN** no notification is raised and the message's reply bar and the unread divider are unchanged

#### Scenario: Open chat
- **WHEN** Bird edits a message while its Chat is open
- **THEN** the message shows the new text and widget in place

### Requirement: Many edits stay small

The server SHALL keep only a bounded number of past revisions of a message its bot edits, so a message edited all day does not fill the bot's message storage. A list or page that began before the edits SHALL still show the message once.

#### Scenario: Hundreds of edits
- **WHEN** a bot edits one message 500 times
- **THEN** the stored log holds at most 8 rows for it, and it reads as its latest text

#### Scenario: A page begun before the edits
- **WHEN** a client reads the first page of a list, the bot then edits an older message 20 times, and the client reads the next page
- **THEN** the next page shows that message exactly once

### Requirement: A message can carry a widget

`chat_post` and `chat_edit` SHALL accept an optional `widget`: HTML text of at most 4 KiB when encoded as JSON, with no control characters but tab and line break. `chat_edit` with a `null` widget SHALL remove it. A message with a widget SHALL also have text, which is what notifications, search, quotes and excerpts use. A post in another bot's channel SHALL NOT carry a widget. `chat_get` SHALL return the bot's own widget; message lists SHALL say only that a message has one. A post retried with the same key and widget SHALL return the first message, and with a different widget SHALL be refused as a conflict. Deleting a message SHALL remove its widget, and a user's edit of a bot's message SHALL leave its widget in place.

#### Scenario: Post and read back
- **WHEN** a bot posts "#12 Login" with a checklist widget
- **THEN** `chat_get` returns the text and the widget, and `chat_list` shows the text's excerpt and that the message has a widget

#### Scenario: Widget without text
- **WHEN** a bot posts, or edits a message to have, a widget and blank text
- **THEN** it is refused and nothing changes

#### Scenario: Too large
- **WHEN** a widget is over the limit
- **THEN** the call is refused, naming the limit, and nothing changes

#### Scenario: Removed
- **WHEN** a bot calls `chat_edit` with a `null` widget
- **THEN** the message shows its text alone

### Requirement: A widget is formatted, never run

Chat SHALL draw a widget from a fixed set of elements: `p`, `div`, `ul`, `ol`, `li`, `br`, `b`, `strong`, `i`, `em`, `code`, `s`, `small`, `span` with a `data-tone` of good, warn, bad, info or muted, `a` with an `http` or `https` address, `progress` with `value` and `max`, and `input type="checkbox"` with `checked`. Any other element SHALL be replaced by what it contains, except that scripts, styles, frames and drawings SHALL be dropped with their contents. Every other attribute SHALL be ignored. No markup the bot wrote SHALL be given to the page as HTML. A widget SHALL run no script, load nothing from the network, take no style from its bot, and offer no control but its links, which open in the user's browser only on a click. A widget that yields nothing to draw SHALL show nothing.

#### Scenario: Hostile markup
- **WHEN** a widget holds a script, an image with an `onerror` handler, an iframe, a `style` attribute and a `javascript:` link
- **THEN** none of them is drawn or run, nothing is requested, and the link's words show as plain text

#### Scenario: Link
- **WHEN** the user presses a link to a pull request in a widget
- **THEN** it opens in the user's browser and Chat stays where it was

### Requirement: A widget shows progress at a glance

A widget SHALL be drawn under its message's text, in Terminay's own type, colours and spacing, in the main stream and in the thread panel. A list whose items each begin with a checkbox SHALL be drawn as a checklist: each item a mark and its words, in as many columns as fit and one on a narrow page. A checkbox SHALL show state only and SHALL NOT be pressable, and a screen reader SHALL hear whether each item is done. A widget SHALL wrap within the message's width and SHALL never scroll Chat sideways.

#### Scenario: Checklist
- **WHEN** a message's widget lists three items, two of them with a checked box
- **THEN** Chat shows two items marked done and one not done, and pressing a mark changes nothing

#### Scenario: Phone
- **WHEN** Chat is 390px wide and shows a message with a six-item checklist
- **THEN** every item is readable and Chat does not scroll sideways

### Requirement: Briefings ask for one live message

A briefing SHALL tell the agent that work with several steps, or followed up by later runs, gets one message per piece of work that it keeps current with `chat_edit`, instead of a new message for each step; that routine progress, including starting, passing checks, merging and cleaning up, is an edit and not a post; that it replies in that message's thread only for what the user must read, which is a problem, a question, or something to review; that when it needs the user it also says so in the live message; and that it records the message's ID where its later runs will find it, such as a follow-up trigger's prompt. It SHALL describe what a widget may hold, with a short example. Work that answers a user's message SHALL keep its live message as a reply in that message's thread, as Executions from a thread reply requires.

#### Scenario: Briefing explains live messages
- **WHEN** any execution is briefed
- **THEN** the briefing names `chat_edit`, says routine progress is an edit and not a new post, says thread replies are for problems, questions and reviews, and says to record the message's ID for later runs

#### Scenario: Tool descriptions agree
- **WHEN** an agent reads the `chat_post` and `chat_edit` descriptions
- **THEN** `chat_post` points to `chat_edit` for progress, and `chat_edit` says it notifies nobody, so news the user must see is a reply
