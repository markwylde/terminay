## Context

The Command Bar's places come from one pure function, `searchHome(groups,
automations, query)` in `src/workspace/homeSearchModel.ts`. `App.tsx` feeds it
the dashboard's project groups and each server's automations, turns its results
into Command Bar items with `commandBarPlaceItems`, and routes a chosen result
through `chooseHomeSearchResult`. Bots were never an input, so a bot cannot be
found however it is spelled (issue #963).

`App.tsx` already holds every attached server's bots in `serverBots`
(`useServerBots`), and `botEntries(serverBots)` in
`src/workspace/bots/botsModel.ts` is the exact list Home's sidebar draws: listed
bots in their store order (ADR-0181), each with its server, server label and,
once Bots or a bot tab has asked for the agent list (`wantAgents()`), its
agent's display name. Home's sidebar opens a bot with
`openBot({ serverId, botId })`, which resolves to the bot's chat tab
(`botTabView` defaults to chat) and brings an open one forward. `App.tsx`
reaches the same handle through `openInHome`, and `selectHome()` brings Home to
the front, as `openAutomationsFromOverview` already does for automations. Home
tabs are opened by typed descriptors (ADR-0040).

Boundary: this stays inside the renderer. Bots are read from state the window
already holds through its client connections; no preload, IPC, server or
protocol surface changes. The project/window and terminal-session boundaries
are untouched: a bot place carries only the server id and bot id the sidebar
already uses.

## Goals / Non-Goals

**Goals:**

- A bot is a place, found by name, ranked like any place.
- Choosing it does what clicking its sidebar row does, from any view, at any
  width (the Command Bar and Home tabs are shared by the compact layout).

**Non-Goals:**

- Searching a bot's agent, description, sessions, messages, memories or
  triggers.
- New Command Bar commands for bots (start, stop, chat) — choosing the place
  opens the bot's tab, where those actions already live.
- Changing which bots are listed; the place search follows `botEntries`.

## Decisions

1. **A `bot` result kind in `searchHome`, with a narrow input type.** Add
   `HomeSearchBot = { serverId, id, name, detail }`, mirroring
   `HomeSearchAutomation`, as an optional fourth argument
   `searchHome(groups, automations, query, bots = [])`. The model stays free of
   bot protocol types and testable with plain objects; appending the argument
   keeps every existing caller valid.
   *Alternative:* pass `BotEntry[]` — couples the search model to the bot
   protocol shape for two strings.

2. **Match on the bot's name only.** The agent's display name is loaded only
   after Bots or a bot tab calls `wantAgents()`, so matching on it would make
   results depend on whether Bots had been visited this session. The agent name
   is shown as detail when known and left empty otherwise.
   *Alternatives:* call `wantAgents()` when the Command Bar opens — a server
   read on every open for a secondary match; fall back to the raw `agentId` —
   an internal id is not user-facing text.

3. **Group order: agents, then bots, then automations, labelled Bots.** Bots
   are standing things like agents; automations schedule them. Bounded by
   `HOME_SEARCH_GROUP_LIMIT`. `GROUP_ORDER` in `CommandBar.tsx` is derived from
   `HOME_SEARCH_KIND_ORDER` mapped through the labels, so the order has one
   source.
   *Alternative:* keep deriving from `Object.values(HOME_SEARCH_KIND_LABELS)` —
   correct only while the label map's key order is kept in step by hand.

4. **Source list is `botEntries(serverBots)`.** Same bots and order as the
   sidebar, so the Command Bar never offers a bot the sidebar hides or misses
   one it shows; turned-off bots are included because the sidebar lists them.
   *Alternative:* read profiles straight from `serverBots` — duplicates
   `listedBots` ordering.

5. **Choosing opens the bot's chat tab in Home.** `selectHome()` then
   `openInHome({ kind: 'bot', serverId, botId })` with no `mode` — the target
   the sidebar row opens, which resolves to the chat tab and reuses an open one.
   *Alternative:* open in `configure` mode — not what clicking the bot does.

6. **Server labels.** `placeServerLabels` comes from `dashboardSources`; bot
   servers come from `connections`. Each bot server's label from `serverBots`
   is added to the map where it is missing, so a bot always names its server
   when more than one connection is attached.

7. **Icon.** Agents use lucide `Bot`; bot places use lucide `BotMessageSquare`
   so the two kinds stay distinguishable in one list.
   *Alternative:* the bot's `BotAvatar` — needs profile data and the avatar
   animation setting threaded through `commandBarPlaceItems` for a 18px glyph.

8. **A banner page hears its new edge when its width changes (CI follow-up).**
   The banner's gutter token narrows below 600px of page, but a banner page
   heard the tokens only at `ui/initialize`, so on a slow host it could stay
   on the wide edge after a resize. `BannerViewBridge.contextChanged()` sends
   `ui/notifications/host-context-changed` as `ViewBridge` does for app
   windows, and `BotBanner` calls it from a `ResizeObserver` on the frame. It
   fixes existing `bot-banner` behaviour and needs no spec delta.
   *Alternative:* poll the alignment in the E2E test — it would hide a real
   misalignment that lasts until the server re-renders.

## Risks / Trade-offs

- [Many bots crowd the results] → bounded at `HOME_SEARCH_GROUP_LIMIT`.
- [Agent name unknown until Bots loads it] → detail is empty until then;
  matching never depends on it.
- [Bot ids are per server] → key `bot:<serverId>:<botId>`; the open target
  carries the server id, as the sidebar does.

## Migration Plan

None. Renderer-only and additive; rollback is a revert.

## Open Questions

None.
