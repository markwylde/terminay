# bot-live-messages Specification

## Purpose

A bot keeps one message up to date instead of posting each step: it edits its own posts quietly, and a post can carry MDX, which the bot writes however it likes and which runs in a sandboxed frame under the message's text.

## Requirements

### Requirement: A bot edits its own messages

The runtime tool `chat_edit` SHALL replace the text, the MDX, or both, of a message the calling execution's bot posted in its own log, whichever of the bot's executions posted it. It SHALL take the message's ID and current revision, SHALL leave what it is not given unchanged, and SHALL return the new revision. It SHALL refuse a user's message, an action entry, a message another bot posted, a message in another bot's log, and a stale revision, and SHALL change nothing when it refuses. The message SHALL keep its place, thread, replies, author, time of posting and attachments. The new text and MDX SHALL be redacted as a post is. An execution that is revoked, or has unread inbox corrections, SHALL be refused as it is for a post.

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
- **WHEN** an edit's text and MDX contain the bot's injected token
- **THEN** the stored text and MDX show `[redacted]` in its place

### Requirement: Repeating an edit is safe

An edit that would leave the message exactly as it is SHALL succeed, return the current revision and record no change, whatever revision it names.

#### Scenario: Retried edit
- **WHEN** an edit succeeds, its answer is lost, and the execution sends the same edit again with the old revision
- **THEN** it succeeds with the current revision, and the message's revision has increased only once

### Requirement: A bot's edit is quiet

A bot's edit SHALL NOT raise a notification, raise an unread count, move or add an unread mark, or start an execution. Open clients SHALL show the edited message without reloading Chat. An edit that changes only the text SHALL NOT restart the message's MDX.

#### Scenario: Editing a message that was read
- **WHEN** every post of Bird's is acknowledged and Bird edits one of them
- **THEN** no notification is raised and the message's reply bar and the unread divider are unchanged

#### Scenario: Open chat
- **WHEN** Bird edits a message while its Chat is open
- **THEN** the message shows the new text and MDX in place

#### Scenario: Only the words change
- **WHEN** the user has pressed a counter in a message's MDX, and Bird edits only the message's text
- **THEN** the new text shows and the counter keeps its value

### Requirement: Many edits stay small

The server SHALL keep only a bounded number of past revisions of a message its bot edits, so a message edited all day does not fill the bot's message storage. A list or page that began before the edits SHALL still show the message once.

#### Scenario: Hundreds of edits
- **WHEN** a bot edits one message 500 times
- **THEN** the stored log holds at most 8 rows for it, and it reads as its latest text

#### Scenario: A page begun before the edits
- **WHEN** a client reads the first page of a list, the bot then edits an older message 20 times, and the client reads the next page
- **THEN** the next page shows that message exactly once

### Requirement: A message can carry MDX

`chat_post` and `chat_edit` SHALL accept an optional `mdx`: MDX text that is not blank, of at most 32 KiB of UTF-8 before and after redaction, with no control characters but tab and line break. `chat_edit` with a `null` mdx SHALL remove it. A message with MDX SHALL also have text, which is what notifications, search, quotes and excerpts use. A post in another bot's channel SHALL NOT carry MDX. `chat_get` and message lists SHALL say that a message has MDX, and `chat_get` with `part: "mdx"` SHALL read the source of one of the bot's own messages in bounded slices. A post retried with the same key and MDX SHALL return the first message, and with different MDX SHALL be refused as a conflict. Deleting a message, or its thread's root, SHALL remove its MDX from the log, and a user's edit of a bot's message SHALL leave its MDX in place.

#### Scenario: Post and read back
- **WHEN** a bot posts "Hello" with 20 KiB of MDX
- **THEN** `chat_get` returns the text and says the message has MDX, following the cursor of `part: "mdx"` returns the whole source, and `chat_list` says the message has MDX

#### Scenario: MDX without text
- **WHEN** a bot posts, or edits a message to have, MDX and blank text
- **THEN** it is refused and nothing changes

#### Scenario: Too large
- **WHEN** MDX is over the limit
- **THEN** the call is refused, naming the limit, and nothing changes

#### Scenario: Removed
- **WHEN** a bot calls `chat_edit` with a `null` mdx
- **THEN** the message shows its text alone

#### Scenario: Another bot's channel
- **WHEN** a bot posts with MDX in another bot's channel
- **THEN** it is refused and nothing is posted

#### Scenario: Nothing to read
- **WHEN** a bot asks for `part: "mdx"` of a message with none, or of a message in another bot's channel
- **THEN** it is refused, and no source is returned

#### Scenario: Changed while reading
- **WHEN** a message's MDX is replaced between two slices
- **THEN** the next slice is refused as a conflict

#### Scenario: Retried post
- **WHEN** a post with MDX is sent again with the same key, once unchanged and once with other MDX
- **THEN** the first returns the first message, and the second is refused as a conflict

#### Scenario: Deleted
- **WHEN** the user deletes a message with MDX
- **THEN** the stored log no longer holds that MDX

#### Scenario: What a notification says
- **WHEN** a message with MDX raises a notification
- **THEN** the notification uses the message's text and holds none of its MDX

### Requirement: Reading message MDX follows bot authority

Reading a message's compiled MDX SHALL require the same authority on the owning server as reading the bot's messages. A client without it SHALL learn nothing, including whether the message has MDX.

#### Scenario: A client without bot authority
- **WHEN** a client without terminal-create authority asks for a message's MDX
- **THEN** it is refused, and the refusal does not reveal whether there is any

### Requirement: MDX is checked when it is posted

The server SHALL compile MDX before a post or an edit stores it, without running it, and SHALL refuse MDX that does not compile, saying what is wrong and, where it is known, on which line. `react` SHALL be the only module MDX can import; any other import, any re-export, `import()`, `import.meta`, and a component that is never defined SHALL be refused by name. A `<style>` element's contents SHALL be read as CSS, as in HTML. Compiling SHALL NOT hold up the server, and MDX that takes more than five seconds to compile SHALL be refused.

#### Scenario: A mistake
- **WHEN** a bot posts MDX whose third line opens a `<div>` that is never closed
- **THEN** the call is refused with the reason and its line, and nothing is posted

#### Scenario: A mistake in an edit
- **WHEN** `chat_edit` is given MDX that does not compile, with new text
- **THEN** it is refused, and the message keeps its text, MDX and revision

#### Scenario: A plain style element
- **WHEN** a bot posts MDX with `<style>h1 { color: red }</style>`
- **THEN** it is accepted, and the heading is red

#### Scenario: Another package
- **WHEN** a bot posts MDX that imports `lodash`
- **THEN** the call is refused, naming `lodash` and saying only `react` can be imported

#### Scenario: Slow to compile
- **WHEN** a bot posts MDX that would take ten seconds to compile
- **THEN** the call is refused as too slow, and the server's other work goes on meanwhile

### Requirement: A message renders its MDX as the bot wrote it

Chat SHALL render a message's MDX under its text, in the main stream and in the thread panel: Markdown, HTML and SVG elements, the bot's own styles, animations and classes, and React components with state and event handlers. MDX with no styles of its own SHALL take Terminay's type and colours in the user's appearance, and no rule of Terminay's SHALL outweigh one the bot writes. Content that fails as it loads or renders SHALL show a short error in its own place and leave the rest of Chat unchanged.

#### Scenario: Styled content
- **WHEN** a bot posts MDX with a `<style>` that gives a heading a gradient and an animation
- **THEN** the heading is drawn with that gradient and animation

#### Scenario: A component with state
- **WHEN** a message's MDX has a button that counts presses with `useState`, and the user presses it twice
- **THEN** it shows 2

#### Scenario: Plain Markdown
- **WHEN** a message's MDX is a heading and a list, in the light and in the dark appearance
- **THEN** each is drawn in Terminay's font and in the colours of that appearance

#### Scenario: A component throws
- **WHEN** a message's MDX throws as it loads, or a component in it throws as it renders
- **THEN** the message's text still shows, with a short error where the MDX would be

### Requirement: Message MDX runs in the app-view sandbox

Message MDX SHALL run only inside the app-view sandbox proxy: an opaque-origin frame with no preload, no host IPC, no protocol access and no Terminay storage. None of it SHALL be given to the workspace page as markup or script. The workspace SHALL accept from it only its start-up, its size and its link requests, and only from its own frame; it SHALL NOT be able to post a message, call a banner action or act for the user. It SHALL NOT be recorded for mirroring. On a host where the proxy cannot be framed, the message SHALL show its text and a note that the content needs a sandboxed frame.

#### Scenario: Reaching for the app
- **WHEN** a message's script reads the parent page's document, or its own `localStorage`
- **THEN** the browser refuses it, and nothing in Terminay changes

#### Scenario: Posting as the user
- **WHEN** a message's script sends the workspace a `ui/message` request, with or without a banner action
- **THEN** it is refused and nothing is posted

#### Scenario: A message from elsewhere
- **WHEN** another frame sends the workspace a message that claims to be from a message's MDX
- **THEN** it is ignored

#### Scenario: Taking the keyboard
- **WHEN** a message's script focuses its own field without the user having used the content
- **THEN** the focus goes back to the composer of the Chat or thread it is in

#### Scenario: A host without the sandbox
- **WHEN** Chat is shown on a host that cannot frame the proxy
- **THEN** the message shows its text and a note, and its MDX does not run

### Requirement: Message MDX has no network

The content security policy of message MDX SHALL be fixed by the workspace and allow no network: everything it shows is in the MDX or in `data:` and `blob:` URLs. An `http` or `https` link SHALL open in the user's browser only on the user's own click, tap or key press in the content, at most one a second. Content that navigates itself SHALL be removed, and the message SHALL say the content closed itself until the bot changes it.

#### Scenario: Fetching
- **WHEN** a message's script calls `fetch`, or its markup names an image, for an `https` address
- **THEN** nothing is requested

#### Scenario: Link
- **WHEN** the user presses a link to a pull request in a message's MDX
- **THEN** it opens in the user's browser and Chat stays where it was

#### Scenario: A link nobody pressed
- **WHEN** a message's script opens a link as it loads, or the user presses a `javascript:` link
- **THEN** nothing opens

#### Scenario: Leaving
- **WHEN** a message's script sets its own location to another page
- **THEN** the other page is not shown, and the message says its content closed itself, also after scrolling away and back, until the bot changes the MDX

### Requirement: Message MDX fits its message

Message MDX SHALL be given the whole width of its message, and SHALL be as tall as its content up to 1200 pixels, beyond which it scrolls inside itself. It SHALL never scroll Chat sideways, and Chat that is at its latest message SHALL stay there as the content takes its height. MDX that is replaced SHALL keep the height it had until the new content takes its own.

#### Scenario: Phone
- **WHEN** Chat is 390px wide and shows MDX with a table wider than the message
- **THEN** the table scrolls inside the content and Chat does not scroll sideways

#### Scenario: Short content
- **WHEN** MDX renders one line
- **THEN** the message is one line taller, with no empty space under it

#### Scenario: At the latest message
- **WHEN** Chat, or a thread, is at its latest message and that message's MDX takes its height
- **THEN** the end of that message stays in view

#### Scenario: Replaced while reading above
- **WHEN** the reader has scrolled up and a bot replaces the latest message's MDX
- **THEN** the message does not close up in between, and Chat stays where the reader is

#### Scenario: Very tall content
- **WHEN** MDX renders 3000 pixels of content
- **THEN** it is 1200 pixels tall in Chat, and its end is reached by scrolling inside it

#### Scenario: Content sized to its frame
- **WHEN** MDX makes itself taller than its frame each time the frame grows
- **THEN** the content stops at 1200 pixels

### Requirement: Only messages near the view run

A message's MDX SHALL start when the message comes near the visible part of Chat, and SHALL stop when the message is far from it, keeping its height so that Chat does not move. Hiding the bot's tab SHALL NOT stop or restart it.

#### Scenario: A long chat
- **WHEN** Chat holds 30 messages with MDX and shows the latest
- **THEN** the MDX of messages far above is not running

#### Scenario: Scrolling back
- **WHEN** the user scrolls away from a message until its MDX stops, and then back
- **THEN** it runs again, and the messages around it have not moved

#### Scenario: Another tab
- **WHEN** the user has pressed a counter in a message's MDX, opens another tab, and comes back
- **THEN** the counter keeps its value

### Requirement: Briefings ask for one live message

A briefing SHALL tell the agent that work with several steps, or followed up by later runs, gets one message per piece of work that it keeps current with `chat_edit`, instead of a new message for each step; that routine progress, including starting, passing checks, merging and cleaning up, is an edit and not a post; that it replies in that message's thread only for what the user must read, which is a problem, a question, or something to review; that when it needs the user it also says so in the live message; and that it records the message's ID where its later runs will find it, such as a follow-up trigger's prompt. It SHALL say that a message may carry MDX, what MDX can hold, that it has no network, what may be imported, that a link opens only on a press, that it cannot act on Terminay (the banner's actions do that), that its scripts are to be light, and that the text must make sense alone, with a short example. Work that answers a user's message SHALL keep its live message as a reply in that message's thread, as Executions from a thread reply requires.

#### Scenario: Briefing explains live messages
- **WHEN** any execution is briefed
- **THEN** the briefing names `chat_edit`, says routine progress is an edit and not a new post, says thread replies are for problems, questions and reviews, and says to record the message's ID for later runs

#### Scenario: Briefing explains MDX
- **WHEN** any execution is briefed
- **THEN** the briefing says a message may carry `mdx` with its own CSS and React components, that it has no network and cannot act on Terminay, and gives an example that compiles

#### Scenario: Tool descriptions agree
- **WHEN** an agent reads the `chat_post` and `chat_edit` descriptions
- **THEN** `chat_post` points to `chat_edit` for progress, and `chat_edit` says it notifies nobody, so news the user must see is a reply
