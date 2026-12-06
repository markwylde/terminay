## MODIFIED Requirements

### Requirement: Sessions

Every user-message execution, every trigger run, every failure investigation, every check-in and every remember pass SHALL be a session of exactly one bot. A session SHALL record:

- its origin: chat, trigger (naming the trigger), Run now (naming the trigger), failure (naming the failures it was started for), check-in (naming the session it watches and how long that session had run), or remember (naming the message it read);
- the agent and model it ran with;
- its start time, end time, and duration;
- its state: queued, running, suspended, needs you, completed, stopped, timed out, failed, or interrupted;
- its transcript of user messages, agent replies, tool activity, and plan updates.

The Sessions tab SHALL:

- list a bot's active sessions (queued, running, or needs you) above its other sessions, each group newest first;
- filter them by origin, including failure, check-in and remember, and by outcome, and search them by text;
- leave remember sessions out of the list unless the origin filter is set to Remember;
- filter them by the trigger that started them, covering both its firings and its Run now sessions;
- show the trigger filter as a removable control naming the trigger, with the name the trigger had when the filter was applied;
- show a selected session's transcript and its runner output;
- for a failure session, show the failures it was started for, each linking to the failed session or trigger;
- for a remember session, show the line it recorded, that it recorded nothing, or that its line could not be written to the memory index, and link to the message it read. Following that link SHALL show the message in Chat, first loading older history as far as the message when it is older than the history shown;
- offer Stop on a running session;
- offer a return to the shared message log without resuming the selected execution.

The listed sessions SHALL be those that match every active filter. Removing the trigger filter, or choosing the Sessions tab itself, SHALL clear only the trigger filter and keep the origin, outcome and text filters. A request to open a specific session SHALL clear the trigger filter, so the requested session is shown, and SHALL show it even when it is a remember session and the origin filter is not Remember. Until the user chooses a session, the first listed session SHALL be selected, and SHALL stay selected while it is listed, even when it ends and moves down the list. A chosen session SHALL stay selected while the list reorders. Applying a trigger filter SHALL select the first listed matching session: the newest active one, or the newest when none is active.

The trigger filter SHALL match a session by the trigger id recorded in its origin, so a deleted or renamed trigger still finds its retained sessions. The server SHALL apply the trigger filter only within the requested bot's sessions. A trigger id that no session of that bot records, including another bot's trigger id, SHALL return no sessions.

#### Scenario: Trigger run is a session

- **WHEN** a schedule trigger fires
- **THEN** a session with origin trigger, naming that trigger, appears in the bot's Sessions tab and recent sessions

#### Scenario: Active sessions listed first

- **WHEN** a bot has a running session and, started after it, four sessions that have completed and one that is suspended
- **THEN** the Sessions tab lists the running session first, followed by the suspended and completed sessions newest first

#### Scenario: Active sessions keep recency order

- **WHEN** a bot has a session that needs you, an older running session and a newer queued session
- **THEN** the Sessions tab lists the queued, running and needs-you sessions newest first, above every session that is not active

#### Scenario: Ended session leaves the active group

- **WHEN** a listed running session completes
- **THEN** the Sessions tab moves it into the other sessions at its newest-first place without the user reloading

#### Scenario: The session being read stays selected when it ends

- **WHEN** the user is reading a running session, either chosen or shown first because nothing was chosen, and it completes
- **THEN** the list moves it among the ended sessions and the same session stays selected and shown

#### Scenario: Reading an ended execution

- **WHEN** a user opens an ended execution
- **THEN** its diagnostics are shown independently of the shared chat, and sending another message creates a fresh execution

#### Scenario: Failure session

- **WHEN** a trigger run fails and the server starts a failure investigation
- **THEN** a session with origin failure appears, the Failure origin filter shows it, and opening it links to the failed trigger run

#### Scenario: Remember sessions are hidden by default

- **WHEN** a user posts two messages to a bot with Remember rules on and then opens its Sessions tab with no origin filter
- **THEN** the list shows the two chat sessions and no remember session

#### Scenario: Inspecting a remember session

- **WHEN** the user sets the origin filter to Remember
- **THEN** the list shows the bot's remember sessions, active ones first and each group newest first, and selecting one shows the line it recorded or that it recorded nothing, with a link to the message it read

#### Scenario: Remember session whose line could not be written

- **WHEN** the user selects a remember session whose line was dropped after every append to the memory index failed
- **THEN** it shows the line and says it was not recorded because the line could not be written to the memory index, and does not say it was recorded

#### Scenario: Opening an older message from a remember session

- **WHEN** the user follows the message link of a remember session whose top-level message is older than the history Chat has loaded
- **THEN** Chat loads older history up to that message, scrolls it into view and highlights it

#### Scenario: Filtering by trigger

- **WHEN** a bot has sessions from chat, from trigger A firing, from Run now on trigger A, and from trigger B, all ended, and the Sessions tab is filtered to trigger A
- **THEN** only the two sessions started by trigger A are listed, newest first, and the newest is selected

#### Scenario: Filtering by a trigger with an active session

- **WHEN** the Sessions tab is filtered to trigger A, whose older session is still running and whose newer session has completed
- **THEN** the running session is listed first and is selected

#### Scenario: Trigger filter combines with other filters

- **WHEN** the Sessions tab is filtered to trigger A and the origin filter is set to Run now
- **THEN** only trigger A's Run now sessions are listed

#### Scenario: No session matches every filter

- **WHEN** the Sessions tab is filtered to a trigger that has never started a session
- **THEN** the list says no sessions match and still shows the trigger filter control

#### Scenario: Clearing the trigger filter

- **WHEN** a user removes the trigger filter control while the outcome filter is set to Failed
- **THEN** the list shows every failed session of the bot, and the outcome filter stays set

#### Scenario: Choosing the Sessions tab clears the trigger filter

- **WHEN** the Sessions tab is filtered to a trigger and the user chooses the Sessions tab
- **THEN** the trigger filter is removed and the other filters are kept

#### Scenario: Opening a specific session clears the trigger filter

- **WHEN** the Sessions tab is filtered to trigger A and the user opens a session of trigger B from Needs you or the recent sessions
- **THEN** the trigger filter is removed and trigger B's session is selected

#### Scenario: Deleted trigger keeps its history

- **WHEN** the Sessions tab is filtered to a trigger that is then deleted, and its sessions are retained
- **THEN** its sessions stay listed under the filter

#### Scenario: Trigger filter is scoped to the bot

- **WHEN** a client asks for a bot's sessions filtered by the id of another bot's trigger
- **THEN** no sessions are returned

## ADDED Requirements

### Requirement: Sessions list keeps up with streaming sessions

While a bot's sessions stream updates, the Sessions tab SHALL stay smooth to scroll, on a phone as on a desktop. It SHALL re-read its list at most about once a second for those updates, and SHALL show the latest state within about a second of the last one. Opening a specific session, or changing a filter, the settled search text, the trigger filter or the bot, SHALL re-read the list at once, and an answer to an earlier read SHALL NOT replace a later one. Unchanged rows SHALL NOT be redrawn.

#### Scenario: A streaming session does not re-read the list on each update

- **WHEN** a running session's transcript grows eight times a second for three seconds while the Sessions tab is open
- **THEN** the tab re-reads its list no more than about once a second, not once per update

#### Scenario: Scrolling while a session streams

- **WHEN** the user scrolls a list of two hundred sessions on a phone while one session streams
- **THEN** each update redraws only the rows whose title, status, origin, duration, age or selection changed, and the rest of the list is not redrawn

#### Scenario: The latest state still shows

- **WHEN** a streaming session completes in the middle of a burst of updates
- **THEN** its row shows it completed within about a second, in its place among the ended sessions

#### Scenario: A slow read is not overlapped

- **WHEN** a list read takes three seconds to answer while a session streams
- **THEN** no other live read starts in that time, and once it answers the list is read once more and shows the latest state

#### Scenario: Filters answer at once

- **WHEN** the user changes the outcome filter while a session streams
- **THEN** the list is re-read at once for the new filter, and a slower answer for the old filter, or its error, does not replace it

#### Scenario: The session being read stays live

- **WHEN** the user reads a running session while its transcript streams
- **THEN** its detail follows the bot's latest state of that session, not only the list's once-a-second read
