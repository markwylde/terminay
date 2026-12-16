# bot-banner Specification

## Purpose

A bot has at most one banner: a page, a summary, data and declared actions shown above its tab. Everything a bot writes to its banner is redacted of injected tokens before the server stores or sends it.

## Requirements

### Requirement: Banner writes are redacted

Before a banner write is checked, stored or answered, the server SHALL replace every exact occurrence of a token value injected into the bot, including secrets bound to the calling execution, with `[redacted]`. This SHALL cover the page, the summary, every data string and object key, each action's id, label and message, and the idempotency key. Limits SHALL apply to the redacted values; the page file and the data SHALL also be within their limits before redaction.

#### Scenario: A page that prints the bot's key

- **WHEN** a bot whose Sign-in is an API key calls `banner_set` with a page, summary, data value, data key, action label, action message and idempotency key that each contain the key
- **THEN** the stored banner, `banner_get` and every client show `[redacted]` where the key was, and `banner.json` holds no copy of the key

#### Scenario: An action id that is the key

- **WHEN** an execution calls `banner_set` with an action whose id is the bot's key
- **THEN** the call is refused as an invalid action id and the banner is unchanged

#### Scenario: Data that carries the key

- **WHEN** an execution calls `banner_data` with a summary and data that contain the bot's key
- **THEN** the stored summary and data show `[redacted]` where the key was

#### Scenario: A clear whose key carries the token

- **WHEN** an execution calls `banner_clear` with an idempotency key that contains the bot's key
- **THEN** the banner is cleared and `banner.json` holds no copy of the key

#### Scenario: An execution secret in the banner

- **WHEN** an execution whose bot has no sign-in puts a secret bound to that execution in its banner summary
- **THEN** the stored summary shows `[redacted]` where the secret was

### Requirement: Redacted banner writes keep their idempotency

A repeated banner write with the same arguments SHALL be answered from its key after redaction, and a reused key with different arguments SHALL be refused, as for any banner write.

#### Scenario: A retried write that carried the key

- **WHEN** an execution repeats a successful `banner_set` whose arguments contained the bot's key, with the same idempotency key and arguments
- **THEN** the call returns the first result and the banner is unchanged

### Requirement: A banner write that cannot be redacted is refused

When the server cannot read the bot's sign-in to redact a banner write, the write SHALL be refused as unavailable and the banner SHALL be unchanged. A write whose execution is stopped while the server prepares redaction SHALL be refused and SHALL change nothing.

#### Scenario: The sign-in cannot be read

- **WHEN** an execution calls `banner_set`, `banner_data` or `banner_clear` and the bot's token sign-in cannot be read
- **THEN** the call is refused and the banner is unchanged

#### Scenario: Stopped while redaction is prepared

- **WHEN** an execution's `banner_data` is waiting for the bot's sign-in to be read and the execution is stopped
- **THEN** the call is refused and the banner is unchanged

### Requirement: A bot has at most one banner

A bot SHALL have at most one banner. A banner SHALL have content (an HTML page), a summary (one line of formatted text), optional data (a JSON value the page reads), up to 16 declared actions, a revision, a content revision, and the time of its last change.

#### Scenario: One banner per bot

- **WHEN** an execution sets a banner for a bot that already has one
- **THEN** the new banner replaces the old one

### Requirement: Banner size limits

A banner's content SHALL be at most 256 KiB, its summary at most 2 KiB on one line with no control characters, and its data at most 32 KiB of JSON. A change that exceeds a limit SHALL be refused with the limit it exceeded, and the banner SHALL be unchanged.

#### Scenario: Content too large

- **WHEN** an execution sets a banner whose content file is 300 KiB
- **THEN** the call is refused naming the 256 KiB limit and the banner is unchanged

### Requirement: Banner revisions only increase

Every change to a banner SHALL increase its revision by one. The content revision SHALL increase only when the content or the actions change. A bot's banner revision SHALL keep increasing across a clear: after `banner_clear`, the bot has no banner, but its next banner SHALL take the revision after the cleared one.

#### Scenario: Data does not change the content revision

- **WHEN** an execution calls `banner_data` on a banner at revision 4 and content revision 2
- **THEN** the banner is at revision 5 and still at content revision 2

#### Scenario: A banner set after a clear

- **WHEN** a banner at revision 7 is cleared, and an execution then sets a new banner
- **THEN** the new banner is at revision 9, not 1

### Requirement: The banner is stored durably

The server SHALL store the banner durably beside the bot's message log, so that it survives a server restart and clearing the chat history. Deleting the bot SHALL delete its banner. No user operation other than deleting the bot SHALL change or remove the banner.

#### Scenario: The banner survives a restart

- **WHEN** a bot has set a banner and the server restarts
- **THEN** the bot tab shows the same banner, at the same revision

#### Scenario: Clearing chat keeps the banner

- **WHEN** the user clears the bot's chat history
- **THEN** the banner is still shown

#### Scenario: Deleting the bot removes the banner

- **WHEN** the user deletes a bot that has a banner
- **THEN** its banner is removed with the bot's other state

### Requirement: Setting the banner

A live execution SHALL set its bot's whole banner with `banner_set`, giving the path of an HTML file it wrote under `/tmp` or `/home/bot`, the summary, and optionally data and actions. The server SHALL read the file from the bot's container with the same bounds and path checks as a chat attachment. The server SHALL derive the bot from the execution capability.

#### Scenario: Set from a file

- **WHEN** an execution writes `/tmp/banner.html` and calls `banner_set` with that path and a summary
- **THEN** the bot tab shows that page, and the summary when collapsed

#### Scenario: A path outside the allowed folders

- **WHEN** an execution calls `banner_set` with the path `/etc/passwd`
- **THEN** the call is refused and the banner is unchanged

### Requirement: Updating the banner's data and summary

A live execution SHALL replace the banner's data, its summary, or both with `banner_data`, without changing its content or actions. `banner_data` and `banner_clear` on a bot with no banner SHALL be refused.

#### Scenario: A new summary without a new page

- **WHEN** an execution calls `banner_data` with a new summary only
- **THEN** the collapsed strip shows the new summary and the page is not reloaded

#### Scenario: No banner

- **WHEN** an execution calls `banner_data` for a bot with no banner
- **THEN** the call is refused

### Requirement: Banner writes are revision-checked and idempotent

`banner_set`, `banner_data` and `banner_clear` SHALL take the banner revision the execution observed and an idempotency key. The server SHALL look up the key first: a repeated key with the same arguments SHALL return the first result without changing the banner, and a repeated key with different arguments SHALL be refused. Otherwise a write against any revision but the current one SHALL be refused as stale before anything changes. A revoked or ended execution SHALL NOT change the banner.

#### Scenario: Two executions update the banner

- **WHEN** two executions read revision 4 and both call `banner_data` with revision 4 and different keys
- **THEN** the first succeeds at revision 5 and the second is refused as stale

#### Scenario: A retried set after it succeeded

- **WHEN** an execution's `banner_set` succeeded at revision 5 and it repeats the same call with the same key and revision 4
- **THEN** the call returns revision 5 again and the banner is unchanged

#### Scenario: A reused key with new arguments

- **WHEN** an execution calls `banner_data` with a key it already used for different data
- **THEN** the call is refused and the banner is unchanged

#### Scenario: A stopped execution

- **WHEN** an execution that was stopped calls `banner_set`
- **THEN** the call is refused and the banner is unchanged

### Requirement: Reading the banner

`banner_get` SHALL return the banner's summary, revision, content revision, the time of its last change, each action's id and label, the byte sizes of its summary, content and data, and its fit reports, or say there is none and give the revision the next banner will follow. Every response SHALL fit the runtime tools' 8 KiB response bound.

#### Scenario: The largest banner reads back

- **WHEN** a banner has 256 KiB of content, 32 KiB of data and 16 actions with 2 KiB messages
- **THEN** `banner_get` returns its overview, every slice of content and data, and each action, with no response over 8 KiB

### Requirement: Reading the banner in parts

`banner_get` SHALL return the content, the data or the summary in slices of at most 6 KiB with a cursor, and one action's message when asked for that action. When the summary would carry the overview past the 8 KiB bound, the overview SHALL leave it out, to be read in parts.

#### Scenario: A long summary beside long labels

- **WHEN** a banner has a 2 KiB summary and sixteen actions with long labels
- **THEN** the overview leaves the summary out and `banner_get` with part `summary` returns it

### Requirement: Declared actions

Each action SHALL have an id of 1 to 40 characters from `A-Z`, `a-z`, `0-9`, `_` and `-`, unique in the banner, a one-line label of at most 80 characters with no control characters, and a message of at most 2 KiB with no control characters other than tabs and line breaks. In a message, `{name}` with a name of 1 to 40 characters from `A-Z`, `a-z`, `0-9` and `_` SHALL be a placeholder; any other brace SHALL be literal text. `banner_set` SHALL refuse actions that break these rules.

#### Scenario: An invalid action id

- **WHEN** an execution sets a banner with an action whose id is `solve now!`
- **THEN** the call is refused and the banner is unchanged

#### Scenario: Literal braces

- **WHEN** an action's message is `Use {} as the empty set for {issue}`
- **THEN** `{issue}` is a placeholder and `{}` stays as written

### Requirement: The banner sits under the bot tab header

In Chat, the bot tab SHALL show the bot's banner directly under the bot tab header, the full width of the tab, above the chat and its side panes. A bot with no banner SHALL show nothing in its place. The banner SHALL appear, change and disappear while the tab is open, without the user reloading it.

#### Scenario: With the context rail shown

- **WHEN** the bot tab shows the context rail and a bot has a banner
- **THEN** the banner spans the width of both the chat and the rail, under the header

#### Scenario: The bot clears its banner

- **WHEN** an execution calls `banner_clear` while the user has the bot tab open
- **THEN** the banner disappears from the tab

### Requirement: The banner is a card across the tab

The expanded banner SHALL be drawn as one card across the width of the tab, on the card colour with a line under it, so the user can see where it starts and ends. Its page SHALL start at the same left edge as the strip above it and the chat under it.

#### Scenario: The page lines up with the strip

- **WHEN** a banner page written with the kit shows on a page 1280 pixels wide, and again on one 390 pixels wide
- **THEN** the page's first heading starts at the same left edge as the strip's "Updated" text

### Requirement: Every banner page starts with Terminay's kit

Every client SHALL load the same kit into every banner page, ahead of the bot's own markup: Terminay's design tokens set to the user's theme and to the banner's edge, Terminay's font, styled body text, headings, links, tables and buttons, and the classes the style guide names. No kit rule SHALL outweigh any rule the bot writes.

#### Scenario: A plain button looks like Terminay's

- **WHEN** a banner page holds `<button class="t-primary">Solve #879</button>` and no CSS of its own
- **THEN** the button is drawn as Terminay's filled primary button, not the browser's default

#### Scenario: The bot's own CSS wins

- **WHEN** a banner page sets `button { background: none }`
- **THEN** its buttons have no background, whatever the kit says

### Requirement: The banner page is painted as part of its card

The kit SHALL paint the banner page in the banner card's colour, so the strip and the page read as one card, and SHALL pad the page's body to the banner's edge.

#### Scenario: Strip and page share a colour

- **WHEN** a banner page with no CSS of its own is shown
- **THEN** the page's background is the same colour as the strip above it

### Requirement: The bot can read a style guide for its banner

`banner_get` with `part: "guide"` SHALL return the banner style guide, whether or not the bot has a banner, within one tool response. The guide SHALL name every kit token and class, say how to lay a page out to fit, and give an example page. The briefing SHALL tell the agent to read it before writing or redesigning a page.

#### Scenario: A bot with no banner reads the guide

- **WHEN** a bot with no banner calls `banner_get` with `part: "guide"`
- **THEN** it receives the guide, which names every class the kit styles

### Requirement: The banner's height follows its content up to a cap

The expanded banner's page SHALL take the height of its content, up to 400 pixels when the page the bot tab is drawn on is 600 pixels wide or wider, and up to 300 pixels when it is narrower. The banner SHALL NOT scroll: content beyond that height is cut off. The user SHALL NOT be able to resize it.

#### Scenario: A short banner

- **WHEN** a banner's content is 180 pixels tall on a wide page
- **THEN** the page area is 180 pixels tall

#### Scenario: A tall banner on a phone

- **WHEN** a banner's content is 500 pixels tall on a page 390 pixels wide
- **THEN** the page area shows its first 300 pixels, and it cannot be scrolled

### Requirement: The banner's content height is measured from its body

The content's height SHALL be measured from the page's body (its scroll height, or the root's laid-out height when larger), not from the document's scroll height, which never falls below the frame's own height. A page that sizes itself to the frame still reports how tall its content is.

#### Scenario: A short page in a frame at the cap

- **WHEN** a page whose content is 180 pixels tall first loads in a frame 400 pixels tall
- **THEN** it reports a height of 180 pixels and the frame shrinks to it

### Requirement: The user collapses the banner to its summary

The banner SHALL have a one-line strip whose only control collapses and expands it. Collapsed, the strip SHALL show the summary on one line, cut short with an ellipsis when it does not fit, and the page SHALL not be running. Expanded, the strip SHALL show when the bot last changed the banner, with the page under it. A banner SHALL be expanded until the user collapses it.

#### Scenario: Collapse

- **WHEN** the user presses the strip's control
- **THEN** the page is hidden and the strip shows the summary on one line

#### Scenario: One control

- **WHEN** the banner is shown
- **THEN** its strip has exactly one control, the collapse toggle, and nothing in the workspace removes the banner

### Requirement: Collapsed state is remembered on the device

Whether a bot's banner is collapsed SHALL be remembered on the device for that bot and server, and never stored on the server. It SHALL hold when the bot replaces its banner.

#### Scenario: Collapsed stays collapsed

- **WHEN** the user collapses a bot's banner, and later the bot replaces the banner
- **THEN** the banner stays collapsed, now showing the new summary

### Requirement: The summary is formatted text, not a page

The summary SHALL be shown in the workspace as formatted text, never run as a page. It SHALL keep only the elements `b`, `strong`, `i`, `em`, `code`, `s`, `small` and `span`, and only the `data-tone` attribute with the values `good`, `warn`, `bad`, `info` or `muted`, drawn in the workspace's own colours. Every other element SHALL be reduced to its text, every other attribute SHALL be dropped, and line breaks SHALL be shown as spaces.

#### Scenario: A tone

- **WHEN** the summary is `<b>07:42</b> · <span data-tone="good">on time</span>`
- **THEN** the time is bold and "on time" is drawn in the workspace's good colour

#### Scenario: A script in the summary

- **WHEN** the summary contains `<img src=x onerror=alert(1)>` or a `style` attribute
- **THEN** nothing runs, no image loads, and the style is ignored

### Requirement: The banner page runs in the app-view sandbox

The banner's content SHALL run only inside the app-view sandbox proxy: an opaque-origin frame with no preload, no host IPC, no protocol access and no Terminay storage, holding only the document it was given. Its script SHALL run, and it SHALL receive the workspace's theme. It SHALL NOT be recorded for mirroring. On a host where the proxy cannot be framed, the banner SHALL show only its strip, with the summary and a note that the banner needs a sandboxed frame this host cannot run.

#### Scenario: A host without the sandbox

- **WHEN** the bot tab is shown on a host that cannot frame the proxy
- **THEN** the strip shows the summary and explains that the banner cannot run here

### Requirement: The banner page has no network

The banner page's content security policy SHALL be fixed by the workspace and allow no network: everything the page shows is in the page or in `data:` and `blob:` URLs. A page that navigates itself SHALL be removed, and the strip SHALL say the banner closed itself until the bot changes the banner.

#### Scenario: A page fetches

- **WHEN** a banner's script calls `fetch` for an `https` address
- **THEN** the request is blocked by the page's policy

#### Scenario: A page navigates itself

- **WHEN** a banner's script sets its own location to another page
- **THEN** the other page does not load, and the strip says the banner closed itself

### Requirement: The banner page talks only through its script interface

The workspace SHALL accept from a banner page only its start-up, its size reports, its action calls and its link requests, and only from the banner's own frame. Every other request SHALL be refused. A link request SHALL be honoured only on the user's own click, tap or key press in the page, at most one a second, and SHALL open the link in the user's browser.

#### Scenario: A page sends a raw chat message

- **WHEN** a banner page posts a `ui/message` request directly
- **THEN** the workspace refuses it and nothing is posted

#### Scenario: A message from elsewhere

- **WHEN** a message claiming to be from the banner arrives from another frame
- **THEN** the workspace ignores it

### Requirement: The banner page reads the bot's data

The banner's script SHALL read the banner's data as `terminay.data` and SHALL be able to register a function with `terminay.onData`, which is called with the new data each time the bot changes only the data or summary. Such a change SHALL NOT reload the page. A change of the content revision SHALL load the new page in place of the old one.

#### Scenario: New numbers without a reload

- **WHEN** the bot calls `banner_data` with a new next-train time while the banner is open
- **THEN** the page's `onData` function receives the new data, and the page is not reloaded

### Requirement: Banner actions need the user's gesture

The page SHALL call an action with `terminay.act(id, values)`. The call SHALL be passed on only while the browser records the user's own click, tap or key press in the banner; a call made without one SHALL be refused and the page told so. The workspace SHALL pass on at most one action from a banner every 5 seconds, the length of the browser's activation window, so that one gesture posts at most one message.

#### Scenario: Action on load

- **WHEN** the page calls `terminay.act` as it loads, before the user touches it
- **THEN** nothing is posted and the call is refused because the user is not using the banner

#### Scenario: A burst of calls

- **WHEN** one click makes the page call `terminay.act` ten times, or again every 1.2 seconds
- **THEN** one message is posted

### Requirement: The server checks every banner action

The server SHALL accept an action only when the bot is enabled, the banner is at the content revision the page was loaded from, the action is declared, every placeholder has a value, and the values are at most 16 strings or finite numbers of at most 256 bytes each with no control characters. These checks SHALL hold at the moment the message is stored. A refused action SHALL post nothing, and the strip SHALL show the reason.

#### Scenario: Undeclared action

- **WHEN** the page calls an action id that the banner does not declare
- **THEN** the server refuses it, nothing is posted, and the strip shows why

#### Scenario: The page changed under the click

- **WHEN** the user clicks an action in a page loaded at content revision 2, after the bot has set content revision 3
- **THEN** the server refuses it as stale, nothing is posted, and the banner loads the new page

#### Scenario: Data changed under the click

- **WHEN** the bot has called `banner_data` since the page loaded, and the user clicks an action
- **THEN** the action is accepted, because the content revision has not changed

#### Scenario: A turned-off bot

- **WHEN** the user clicks an action of a bot that is turned off
- **THEN** nothing is posted and the strip says the bot is turned off

### Requirement: Action values are filled in as text

The server SHALL fill each placeholder in an action's message once, inserting values as text that is never read as a further placeholder, and writing numbers in their plain decimal form.

#### Scenario: A value that looks like a placeholder

- **WHEN** an action's message is `Solve {issue}` and the page sends `{ issue: "{other}" }`
- **THEN** the message posted is `Solve {other}`

#### Scenario: A number

- **WHEN** an action's message is `Solve issue #{issue}` and the page sends `{ issue: 879 }`
- **THEN** the message posted is `Solve issue #879`

### Requirement: Banner actions post messages as the user

An accepted action SHALL post its filled message as a user message, recording the banner action, its label and its values as the message's origin, and the message SHALL start a fresh execution exactly as a message the user typed does. The page's call SHALL resolve once the message is stored, without waiting for the execution to start.

#### Scenario: A button starts a session

- **WHEN** the user clicks a button that calls `terminay.act('solve', { issue: 879 })`, and the banner declares `solve` with the message "Solve issue #{issue}"
- **THEN** "Solve issue #879" is posted in chat as the user, labelled as sent from the banner, and a fresh execution starts for it

#### Scenario: An action names another bot

- **WHEN** an action's message is `@Newsy what is new?` and the user clicks it
- **THEN** the message is posted, but no other bot is mentioned or handed the message, because the bot wrote its words

### Requirement: The workspace reports how the banner fits

While a banner is expanded, the workspace SHALL report to the server the content's height, the width of the page the banner is drawn on, and the content revision, after the page's first size report and again whenever that height changes, at most once a second.

#### Scenario: The bot learns its page overflowed

- **WHEN** the user opens a banner on a phone and its content measures 420 pixels
- **THEN** `banner_get` reports the narrow width, a content height of 420, and an overflow of 120 pixels

### Requirement: The server keeps fit reports in memory

The server SHALL keep, in memory, the latest fit report for the current content revision for a wide page and for a narrow page, and `banner_get` SHALL return them with how many pixels the content exceeds the cap for that width. A report SHALL be information only: it SHALL NOT change the banner, its revision or its events.

#### Scenario: Reports follow the content revision

- **WHEN** the bot sets a new banner
- **THEN** `banner_get` reports no fit until the new page has been shown

### Requirement: Briefings explain the banner

Every execution briefing other than a remember execution's SHALL tell the agent what the banner is for and SHALL state: the space and caps; that the page must lay itself out to fit, favouring a wide layout, reflowing for a narrow one and not sizing itself to the frame; the summary's one line and formatting; and the banner's current revision, or that there is none.

#### Scenario: A briefing names the banner

- **WHEN** an execution starts for a bot whose banner is at revision 3
- **THEN** its briefing explains the banner tools and the space, and names revision 3

### Requirement: Briefings explain banner updates and actions

Every execution briefing other than a remember execution's SHALL state that the banner page has no network and updates through `banner_data` and `terminay.onData`; how to declare and call actions, which arrive as user messages; that `banner_get` reports fit and an overflow should be fixed; and that the page has Terminay's look built in, with a style guide to read before writing one.

#### Scenario: A briefing explains actions

- **WHEN** an execution starts for any bot
- **THEN** its briefing says a page calls `terminay.act` with an action the bot declared, the click arrives as a user message, and `banner_get` reports overflow to fix

### Requirement: Banner access follows bot authority

Reading a bot's banner, calling a banner action and sending a fit report SHALL require the same authority on the owning server as every other bot operation. A client without it SHALL learn nothing about the banner, including whether one exists.

#### Scenario: A client without bot authority

- **WHEN** a client without terminal-create authority asks for a bot's banner
- **THEN** it is refused, and the refusal does not reveal whether the bot has a banner
