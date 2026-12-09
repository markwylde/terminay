## Why

Typing a bot's name into the Command Bar (Cmd+L) finds nothing. In issue #963 a
bot named **Rainy** is listed in Home's sidebar and in the Bots section, yet
searching "Rainy" shows "Nothing matches your search." A person who can reach a
project, tab, agent or automation by name from the Command Bar expects to reach
a bot the same way.

The cause is that places never include bots: the place search
(`searchHome` in `src/workspace/homeSearchModel.ts`) indexes Home's sections,
projects, tabs, agents and automations only, and the Command Bar contract in
`settings-shortcuts-and-desktop-integration` lists exactly those kinds.

## What Changes

- Every bot of every attached connection that serves bots becomes a Command Bar
  place, matched by its name with the same case-insensitive, start-of-word-first
  ranking as every other place.
- Bot places are grouped under **Bots**, after agents and before automations,
  bounded like every other kind. A turned-off bot is still a place, as it is
  still listed in the sidebar.
- A bot place shows its agent's name as its detail once that is known, and
  names its server when more than one connection is attached.
- Choosing a bot place selects Home and opens that bot's chat tab, exactly as
  choosing its row in Home's sidebar does, reusing the tab if it is open.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-shortcuts-and-desktop-integration`: the **Command Bar contents**
  requirement adds bots to places, their group order, and what choosing one does.

## Impact

- `src/workspace/homeSearchModel.ts`: a `bot` result kind, its label, its
  position in the group order, and bot matching.
- `src/workspace/CommandBar.tsx`: an icon for bot places; the group order is
  derived from `HOME_SEARCH_KIND_ORDER`.
- `src/App.tsx`: feeds the window's bots into the place search, names their
  server, and opens a bot place in Home.
- Tests: `scripts/home-search-model.test.mjs` (run by `npm run smoke`) and a new
  case in `e2e/bots.spec.ts`.
- Renderer only. No protocol, server or preload change; bots are read from the
  same `useServerBots` state Home's sidebar already draws.
