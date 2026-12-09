## MODIFIED Requirements

### Requirement: Home overview section

The Home section SHALL present a set of overview widgets derived from the same workspace inventory, agent state, connection state, automation state, bot state, workflow state, and notifications that the rest of the workspace uses, so that no count ever reads differently here than elsewhere. The widget catalogue SHALL be:

- **Quick actions**: New project, New bot, New automation, Open Command Bar, and Settings. Each SHALL do exactly what the command of the same name in Home's Command Bar does.
- **Needs you**: every agent in Needs you, every bot session waiting on the user, and every workflow that has a step needing input or failed.
- **Agents**: agents counted by canonical state group (Needs you, Working, Done, Idle) as a ring with a labelled legend.
- **Workflows**: the workflows attached to running terminals.
- **Bots**: each bot's activity and environment, and the next trigger firing.
- **Run history**: the most recent automation runs, with their success rate.
- **Pull requests**: the pull requests of the folders that hold panels.
- **Notifications**: the notifications the Notifications control lists, each of which can be opened or dismissed.
- **Projects**: each open project with its colour, emoji, and per-status counts.
- **Bot sessions**: the most recent bot sessions across bots, with their state.
- **Bookmarks**: the most recently made bookmarks of bot messages and threads across bots.
- **Automations**: active automations with the next scheduled run.
- **Recordings**: the most recent recordings of the server the window is working in.
- **Tabs**: the number of open tabs, with how many are terminals.
- **Connections**: remote connections and connected devices.

With more than one connection attached, each count SHALL cover every attached connection, and every automation and bot widget SHALL name the server that owns each item it lists. The Workflows and Pull requests widgets and the workflow part of Needs you SHALL cover only the server whose panels the window holds, and SHALL name each other attached server as not counted. A connection that is unavailable SHALL be shown as unavailable rather than counted as zero. Every widget except Recordings SHALL update live while shown. A status colour SHALL always be accompanied by a label or an accessible name. An item SHALL be identified by its server together with its own id, so that equal ids on two servers are never confused.

Activating a widget item SHALL take the user to the place that holds its detail: the project and agent widgets SHALL open the Tabs section; an agent, workflow, notification, or pull request SHALL activate its panel in its project; a bot or bot session SHALL open that bot's tab; a bookmark SHALL open that bookmark as Opening a bookmark sets out (bot-bookmarks); an automation SHALL open that automation's tab; a run SHALL open that run's tab; a recording SHALL open its replay tab; and the offer to create an automation SHALL open a new automation tab. Each SHALL bring an already open tab to the front rather than opening a second. A target SHALL be resolved when it is activated, so activating an item whose target has gone does nothing. Dismissing a notification SHALL do exactly what dismissing it from the Notifications control does.

#### Scenario: Counts reflect the workspace

- **WHEN** a workspace holds three projects, seven tabs of which five are terminals, and two agents that need the user
- **THEN** the overview shows three projects, seven tabs with five terminals, and two agents in Needs you

#### Scenario: Live update

- **WHEN** an agent moves from Working to Done while the Home section is shown
- **THEN** the agent counts update without the user leaving the section

#### Scenario: Unavailable connection

- **WHEN** one attached connection is offline
- **THEN** its share of the counts is shown as unavailable rather than zero

#### Scenario: Activating an automation run

- **WHEN** a user activates a run in the run-history widget
- **THEN** that run's tab opens in front, and the Home section's tab stays open behind it

#### Scenario: Empty workspace

- **WHEN** the workspace holds one empty project and no automations
- **THEN** the overview shows one project, zero tabs, zero agents, and an empty automations widget that offers to create an automation

#### Scenario: Two servers

- **WHEN** a window holds the panels of server A and is also attached to server B, and both have a bot with the same id
- **THEN** the Bots widget lists both bots, each named with its server, and the Workflows widget lists only server A's workflows and names B as not counted

#### Scenario: A target that has gone

- **WHEN** a user activates a workflow row whose terminal closed after the row was shown
- **THEN** nothing is activated and Home stays as it was

## ADDED Requirements

### Requirement: Bookmarks widget

The Bookmarks widget SHALL list the eight most recently made bookmarks across the bots of every attached connection that keeps bookmarks, most recent first. Each row SHALL show the bookmark's title, its bot's name, whether it is a thread, and when it was made; with more than one connection attached it SHALL also name the bot's server. Activating a row SHALL open the bookmark (bot-bookmarks, Opening a bookmark). With no bookmarks it SHALL say "No bookmarks yet." A connection that is unavailable, or whose bookmarks could not be read, SHALL be named as unavailable rather than counted as having none, and a connection that does not keep bookmarks SHALL be left out. The widget SHALL update live as bookmarks are made, renamed and removed. It SHALL be shown by default, at the small size, after Bot sessions.

#### Scenario: Recent bookmarks

- **WHEN** the user has bookmarked messages in two bots
- **THEN** the Bookmarks widget lists them across both bots, the most recent first, each with its bot

#### Scenario: Open from the widget

- **WHEN** the user activates a bookmark of a reply in the Bookmarks widget
- **THEN** the bot's tab comes forward with the reply's thread open and the reply highlighted

#### Scenario: No bookmarks

- **WHEN** no bot has a bookmark
- **THEN** the Bookmarks widget says "No bookmarks yet."

#### Scenario: Removed elsewhere

- **WHEN** the Home overview is shown and a bookmarked message is deleted on another device
- **THEN** its row leaves the Bookmarks widget without reloading

#### Scenario: Two servers

- **WHEN** the window is attached to servers A and B, each with a bookmarked bot of the same id
- **THEN** the widget lists both bookmarks, each naming its server, and each opens its own server's bot

#### Scenario: One server offline

- **WHEN** one attached server is offline
- **THEN** the widget names that server as unavailable and lists the other server's bookmarks
