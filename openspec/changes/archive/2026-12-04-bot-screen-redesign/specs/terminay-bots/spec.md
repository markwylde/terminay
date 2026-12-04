## MODIFIED Requirements

### Requirement: Bots section

The Bots section of Home SHALL present every bot on the attached servers as a fleet dashboard. Each bot SHALL appear as a card showing:

- its avatar, name, description, agent, and model;
- its environment state;
- its activity: working, needs you, queued, idle, or stopped;
- its latest session;
- its next trigger.

The dashboard SHALL offer filters for all bots, working, needs you, and stopped. It SHALL show a summary of the container engine: which engine is in use (Docker or Podman), whether it is available, how many bot containers are running, and whether the image is built and current. A **Needs you** list SHALL show every session, from any bot, that waits on the user.

Activating a card SHALL open that bot's tab, or bring it to the front if it is already open. Activating a Needs you entry SHALL open that session in its bot's settings tab. The section SHALL offer to create a bot. Cards SHALL update live while the section is shown.

#### Scenario: Opening a bot

- **WHEN** a user activates the Bird card and no Bird tab is open
- **THEN** a Home tab titled Bird opens in front

#### Scenario: Bot tab already open

- **WHEN** a user activates the Bird card while a Bird tab is open behind another tab
- **THEN** that tab comes to the front and no second Bird tab opens

#### Scenario: Live state

- **WHEN** a bot's session starts while the Bots section is shown
- **THEN** that bot's card shows working without the user leaving the section

#### Scenario: Needs you

- **WHEN** a bot's session waits on a permission decision
- **THEN** the session appears in the Needs you list, and activating it opens the bot's settings tab on that session

### Requirement: Bot tabs

A bot tab SHALL be a Home tab that belongs to the Bots section. Its title SHALL be the bot's name, shown with its avatar. It SHALL show the bot's chat: its conversation, with a context rail the user can hide. The rail shows a live view-only thumbnail of the bot's desktop, the bot's recent sessions, its upcoming trigger firings, and shortcuts to Files, Shell, and Desktop.

A bot's settings SHALL be shown in a bot settings tab of their own (see Bot settings tab), not in its bot tab. A bot tab SHALL keep its unsent text and scroll position, as Home tabs keep their state. Renaming a bot SHALL retitle its tabs. Deleting a bot SHALL close its bot tab and its bot settings tab on every device. A bot that has just been created SHALL open its bot settings tab on Agent, where it chooses its sign-in. Chat's way to sign in a bot that is not signed in SHALL open the bot settings tab on Agent.

#### Scenario: Switching modes

- **WHEN** a user in a bot tab chooses Bot settings from the bot menu
- **THEN** the bot's settings are shown in their own tab, and the bot tab still shows the chat and its context rail

#### Scenario: Unsent message kept

- **WHEN** a user types a message into a bot's chat without sending it, opens another Home tab, and returns
- **THEN** the message is still in the composer as typed

#### Scenario: Bot deleted elsewhere

- **WHEN** a bot is deleted from another device while its bot tab and its bot settings tab are open
- **THEN** both tabs close and the device shows that the bot was deleted

#### Scenario: A new bot opens on Agent

- **WHEN** a user creates a bot
- **THEN** its bot settings tab opens with the Agent tab in front, showing its Sign-in

#### Scenario: Signing in from Chat

- **WHEN** a bot that is not signed in offers a way to sign in from Chat, and the user follows it
- **THEN** the bot's settings tab comes forward on Agent

### Requirement: Bot tab sidebar toggle

A bot tab's header SHALL offer a sidebar toggle while its page is 600 pixels
wide or wider and no thread is open. The toggle SHALL sit at the trailing end
of the header's actions, after the bot menu's button, and SHALL be reachable
with Tab. It SHALL be the bare panel-right icon, named "Toggle sidebar" to
assistive technology and in its tooltip, and SHALL be pressed while the
context rail is shown. A bot settings tab SHALL show no sidebar toggle.

#### Scenario: The toggle beside Configure

- **WHEN** a user opens a bot tab on a page 1280 pixels wide
- **THEN** the header's last action is a pressed "Toggle sidebar" button after the bot menu's button, reachable with Tab

#### Scenario: No toggle in Configure

- **WHEN** a user opens a bot's settings tab
- **THEN** its header shows no sidebar toggle

#### Scenario: No toggle on a narrow page

- **WHEN** a bot tab is on a page narrower than 600 pixels
- **THEN** the header shows no sidebar toggle and its menu offers none

## REMOVED Requirements

### Requirement: Configure's places on a narrow bot tab

**Reason**: A bot's settings are no longer a Configure mode of its bot tab; they have a tab of their own.
**Migration**: Covered by "Bot settings places on a narrow tab", which keeps the same one-place-at-a-time behaviour in the bot settings tab.

## ADDED Requirements

### Requirement: Bot settings tab

A bot's settings SHALL open as a Home tab of their own in the Bots section, one per bot per device; opening it again SHALL bring the open one forward. This tab is the bot's Configure view. Its title SHALL be the bot's name followed by "settings", shown with the bot's avatar. It SHALL show the bot's header and Configure's places: Profile, Agent, Environment, Memories, Triggers, and Sessions. From 600px it SHALL open on Profile the first time; it SHALL keep its chosen place as Home tabs keep their state. It SHALL NOT acknowledge the bot's posts.

Every way into a bot's settings SHALL open this tab, at the place it names when it names one: the bot menu's Bot settings, the context rail's shortcuts, Chat's links to a setting, a trigger or the memory index, Chat's link to sign in, a new bot, and a Needs you entry for one of the bot's sessions. A link in the settings tab to a message or to Chat SHALL bring the bot's tab forward, showing that message.

#### Scenario: Opening Bot settings

- **WHEN** a user chooses Bot settings from a bot tab's menu
- **THEN** a Home tab titled with the bot's name and "settings" opens beside the bot tab, showing Profile, and the bot tab stays open showing its chat

#### Scenario: Opening it again

- **WHEN** a bot's settings tab is open on Triggers behind another tab and the user chooses Bot settings again
- **THEN** that tab comes forward on Triggers and no second settings tab opens

#### Scenario: A rail shortcut names a place

- **WHEN** a user presses Files in a bot tab's context rail
- **THEN** the bot's settings tab comes forward on Environment showing Files

#### Scenario: A session from Needs you

- **WHEN** a user opens a Needs you entry for one of a bot's sessions
- **THEN** the bot's settings tab comes forward on Sessions with that session selected

#### Scenario: Back to the chat

- **WHEN** a user in a bot's settings tab opens a session's message in Chat
- **THEN** the bot's tab comes forward with that message in view

### Requirement: Bot settings places on a narrow tab

When a bot settings tab is narrower than 600px, it SHALL show one place at a time under a back link that names the bot. The back link SHALL lead to a list of the places as rows, each with its icon and, where it has one, its count. Opening the tab without naming a place SHALL open on that list; opening a named place SHALL open that place. A view opened inside Environment SHALL show a back link to Environment in the same row at every width.

#### Scenario: From Profile to Triggers on a phone

- **WHEN** a user on a narrow bot settings tab showing Profile presses the back link and then Triggers
- **THEN** the list of places is shown, and then Triggers

#### Scenario: Bot settings opens on its places on a phone

- **WHEN** a user on a 390px bot tab chooses Bot settings from the bot menu
- **THEN** the bot settings tab shows the list of places, with no place open

#### Scenario: A new bot on a phone

- **WHEN** a user creates a bot on a 390px tab
- **THEN** Agent is shown under a back link that names the bot

#### Scenario: A named place on a phone

- **WHEN** a user on a 390px bot tab follows a link in Chat to the bot's Triggers, or a Needs you entry opens one of its sessions
- **THEN** that place is shown in the bot settings tab, under a back link that names the bot

#### Scenario: Files inside Environment

- **WHEN** a user opens Files from Environment
- **THEN** the tabs' row shows a link back to Environment and the title Files

### Requirement: Bot tab header

The header of a bot tab and of a bot settings tab SHALL show the bot's avatar with its activity dot, the bot's name on one line, and, after the name, what the bot is doing: its status word, followed by how many of its sessions are active when any are, as "Working · 2 sessions active". A session is active while it is queued, running, or waiting on the user. A bot that is turned off SHALL show Stopped, turned off. The status SHALL be shown at every width; when the header is short of room the status SHALL give way first and then the name SHALL end in an ellipsis, so neither overlaps a control. The status SHALL be announced to assistive technology. The header's actions SHALL be the bot menu's button and, in a bot tab from 600px, the sidebar toggle.

#### Scenario: A working bot

- **WHEN** a bot has one running session and the user opens its tab on a wide page
- **THEN** the header shows its name followed by "Working · 1 session active", and no agent, model or container

#### Scenario: An idle bot

- **WHEN** a bot has no active session
- **THEN** the header shows its name followed by "Idle"

#### Scenario: Status on a phone

- **WHEN** a working bot's tab is 390px wide
- **THEN** the header shows the status after the name, and the bot menu's button is fully visible

#### Scenario: A turned-off bot

- **WHEN** a bot is disabled
- **THEN** the header shows Stopped, turned off after its name

#### Scenario: Long bot name

- **WHEN** a bot's name is longer than its header has room for
- **THEN** the status gives way, the name ends in an ellipsis, and neither overlaps any control

### Requirement: Bot menu

A bot's header SHALL end with one settings button, a bare cog icon named "Bot menu" to assistive technology and in its tooltip, at every width. It SHALL open a menu joined to the button, as a sheet on a phone. In a bot tab the menu SHALL offer, in order: Bot settings; Clear all unreads; Stop all sessions; Disable bot, or Enable bot while the bot is turned off, after a line and only when the server can change a bot's availability; and Clear chat…, last, after a line, only while the chat has messages. In a bot settings tab it SHALL offer Chat in place of Bot settings, then Stop all sessions and Disable bot or Enable bot as above. Clear all unreads SHALL be unavailable, saying "Nothing is unread", when nothing is unread; Stop all sessions SHALL be unavailable, saying "No session is running", when no session is active. Stop all sessions SHALL stop every active session of the bot without asking first, as each session's Stop does. Clear chat… SHALL ask for confirmation as Clear chat does. The menu SHALL be operable from the keyboard, SHALL close when an item is chosen, on Escape, or on a press outside it, and SHALL return focus to its button when closed with Escape.

#### Scenario: The bot tab's menu

- **WHEN** a user opens the bot menu in a bot tab whose chat has messages, on a server that can change availability
- **THEN** it offers Bot settings, Clear all unreads, Stop all sessions, Disable bot, and Clear chat… last after a line

#### Scenario: The settings tab's menu

- **WHEN** a user opens the bot menu in a bot's settings tab
- **THEN** it offers Chat, Stop all sessions, and Disable bot, and choosing Chat brings the bot's tab forward

#### Scenario: Stopping every session

- **WHEN** a bot has two active sessions and the user chooses Stop all sessions
- **THEN** both sessions stop and the header no longer counts any active

#### Scenario: Nothing to stop

- **WHEN** a user opens the bot menu while no session is active
- **THEN** Stop all sessions is unavailable and says "No session is running"

#### Scenario: Nothing unread

- **WHEN** a user opens the bot menu in a chat with no unread divider and no thread marked new
- **THEN** Clear all unreads is unavailable and says "Nothing is unread"

#### Scenario: Clearing the chat asks first

- **WHEN** a user chooses Clear chat… from the bot menu
- **THEN** a confirmation asks before the message log is cleared

#### Scenario: Disabling from the menu

- **WHEN** a user chooses Disable bot from the bot menu
- **THEN** the bot is turned off, the header shows Stopped, turned off, and the menu offers Enable bot

#### Scenario: Server without bot availability

- **WHEN** a user opens the bot menu on a server that cannot change a bot's availability
- **THEN** the menu offers neither Disable bot nor Enable bot

### Requirement: Bot chat composers fold until focused

The message box in a bot's chat and the reply box in a thread panel SHALL each be folded while it holds no text, no files and no error, no post is under way, and nothing in it has focus. A folded box SHALL be one line tall, show its placeholder, and show none of its controls, and nothing in it but the text box SHALL be reachable with Tab. Focusing the text box SHALL open it: it SHALL grow to its usual size and show its controls in a short animation, or at once when the user prefers reduced motion. An open box SHALL fold again when focus leaves it while it is still empty; the window itself losing focus SHALL NOT fold it. Its controls SHALL be Attach, drawn as a bare paperclip icon named "Attach files", and Send, or Reply in a thread. Dropping or pasting files SHALL work on a folded box, and opens it.

#### Scenario: A folded message box

- **WHEN** a user opens a bot's chat with no unsent text and nothing focused in its composer
- **THEN** the message box is one line tall and neither Attach nor Send is shown

#### Scenario: Focusing opens it

- **WHEN** the user clicks into the folded message box
- **THEN** it grows to at least three lines and shows Attach as a paperclip icon and Send

#### Scenario: Leaving an empty box folds it

- **WHEN** the user focuses the message box and then clicks elsewhere in the chat without typing
- **THEN** the message box folds back to one line

#### Scenario: A draft keeps it open

- **WHEN** the user types into the message box and then clicks elsewhere
- **THEN** the message box stays open, showing the draft and its controls

#### Scenario: A restored draft is open

- **WHEN** a user leaves a draft in the message box, opens another Home tab, and returns
- **THEN** the message box is open, showing the draft and its controls

#### Scenario: Dropping a file on a folded box

- **WHEN** a user drops an image onto the folded message box
- **THEN** the box opens with the image waiting to be sent

#### Scenario: A thread's reply box

- **WHEN** a user opens a thread and has not focused its reply box
- **THEN** the reply box is one line tall with no Attach or Reply shown, and focusing it opens it

#### Scenario: Reduced motion

- **WHEN** a user who prefers reduced motion focuses a folded message box
- **THEN** it opens at once, with no animation

### Requirement: Unread threads band

While one or more threads among the messages Chat has loaded are marked new on this device, the chat SHALL show a band pinned to the top of its message area, visible however far the transcript is scrolled. The band SHALL say how many such threads there are ("1 thread with new replies", "3 threads with new replies") and SHALL offer Open, which opens the earliest of those threads in the thread panel and brings its message into view, and Mark all read, which does what Clear all unreads does. Opening a thread by any means SHALL stop it being marked new on this device. The band SHALL be announced politely to assistive technology when it appears or its count changes, and SHALL go when no such thread is left.

#### Scenario: Two threads with new replies

- **WHEN** a bot replies in two threads while the user is elsewhere, and the user then opens Chat
- **THEN** a band at the top of the message area says "2 threads with new replies", and stays there while the user scrolls

#### Scenario: Opening the next thread

- **WHEN** the user presses Open on the band
- **THEN** the earlier of the two threads opens beside the chat, its reply bar is no longer marked new, and the band says "1 thread with new replies"

#### Scenario: A reply read as it arrives

- **WHEN** the user is reading at the bottom of Chat and the bot replies in a thread
- **THEN** that thread is not marked new and no band appears

#### Scenario: No new threads

- **WHEN** no thread in Chat has a reply this device has not read
- **THEN** no band is shown

### Requirement: Clearing all unreads

Clear all unreads, from the bot menu or the unread threads band, SHALL move this device's read position for the bot to the latest message this view has observed, so no unread divider and no new reply bar is shown and the unread threads band goes. It SHALL also acknowledge the bot's posts through that message for every client, so the bot's notification clears wherever no later post remains. It SHALL NOT change the message log.

#### Scenario: Clearing unreads

- **WHEN** a chat shows an unread divider and two threads marked new, and the user chooses Clear all unreads
- **THEN** the divider and the new marks go, the unread threads band goes, and the bot's notification clears on every device
