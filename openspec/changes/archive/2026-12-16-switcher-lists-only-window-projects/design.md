## Context

`dashboardSources` in `src/App.tsx` joins the window's projects with `elsewhereTerminals(...)`: the automation space and projects of other views (ADR-0071). The Tabs section, Home's overview, the Workflows section, Command Bar search and `buildCompactSwitcherGroups` all read it. The first four route activation through `activateDashboardRow`, which knows where an elsewhere project is. The switcher also offers close, edit, create, reorder and folder actions, which only resolve projects in `projectsRef`. `closeProject` returns when the id is not there; the server would refuse it anyway (`the automation space cannot be closed`).

For an automation terminal, `activateDashboardRow` calls `openInHome` without `selectHome`.

## Goals / Non-Goals

**Goals:** every entry on the switcher can be acted on; every activation of an automation terminal shows it.

**Non-Goals:** letting a user close the automation space; changing the Tabs section, server refusals, or how long a kept run terminal lives; revealing a bot action in the automation space.

## Decisions

### 1. The switcher gets the window's own sources

Two source lists are built: the window's (its projects on each attached server) and the Tabs list, which is the window's with elsewhere appended. The switcher reads the first. Nothing downstream needs to know about a project it cannot act on.

Alternative: keep elsewhere entries and disable their controls. Rejected: `automations` already says the space never appears in the switcher, and every switcher action would need an exception. Alternative: make the actions work on other windows' projects. Rejected: closing or editing from a window that does not show the project is new behaviour, and activating it from Tabs already brings it in.

The drawer's "N tabs open" line describes the Tabs section, so it counts the Tabs list.

### 2. Activation shows Home itself

`activateDashboardRow` selects Home before opening the automation terminal. `openInHome` stays a pure "open a tab" call, because the server desktop and others decide about Home themselves.

It resolves the panel in the elsewhere inventory first, by the server and project the row names, and does nothing when the terminal has gone, as the ordinary path does. An overview row, such as a workflow's, resolves its panel in the elsewhere inventory too, so it is not dropped before it gets there. Elsewhere holds the window's current server only, so a row of another server still goes to that server first.

### 3. An agent elsewhere resolves to its terminal's row

`activateDashboardAgent` finds the agent's terminal in the elsewhere inventory and hands that row to `activateDashboardRow`, so there is one rule about where elsewhere terminals open. For another view's project that rule brings the project in and leaves which panel is in front to the project, as it does for a terminal row today.

Boundary: none is crossed. The reserved space stays server-owned and refused by the server; this only changes what the client presents.

## Risks / Trade-offs

- [A narrow Desktop window no longer reaches another window's project from the switcher] → Tabs still lists it and brings it in. Its rail entry could not be closed, edited or given a terminal.
- [A waiting automation agent no longer shows under the drawer's "Needs you"] → it stays in Tabs and Automations, and the `automations` spec already excludes it from the switcher.
