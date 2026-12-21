## Context

`BotStore.putTrigger` replaces a trigger by filtering it out and appending the new copy, so stored order is "last saved last". `BotTriggers.list()` returns stored order, the bot protocol's `triggers` operation returns that list, and the Triggers tab renders it as received. A toggle is a save, so the toggled row drops to the bottom.

The runtime tools are different: `triggers_list` (runtimeTriggers.ts) and `bots_triggers_list` (runtimeInspect.ts) already re-sort by id, so they are stable across saves.

## Goals / Non-Goals

**Goals:**
- The Triggers tab and the bot protocol's trigger list order triggers by name.
- Toggling or editing a trigger never moves it.

**Non-Goals:**
- User-defined manual ordering.
- Changing the stored order or the store format; the store stays append-on-save.
- Re-ordering the runtime `triggers_list` and `bots_triggers_list` tools. Both are already stable. `bots_triggers_list` redacts names with the source bot's credentials after listing, and ordering it by unredacted name would leak ordering information about a redacted secret.
- Ordering of firings, upcoming firings or the context rail, which stay in time order.

## Decisions

- **Sort at read time, not in the store.** `BotTriggers.list()` sorts the bot's triggers before returning them. Rewriting `putTrigger` to keep position would fix toggles but not give a name order. Alternative rejected: sorting in `BotStore.triggers()`, which many internal loops use and which need no order.
- **One comparator in `@terminay/protocol`.** `compareBotTriggers(a, b)` compares `name` with a module-level `Intl.Collator('en', { sensitivity: 'accent', numeric: true })`, then `id` by code unit. A fixed locale keeps the server and every client in the same order. `accent` ignores case but keeps `é` distinct from `e`, so only names that differ by case alone fall to the id tie-break. `numeric` puts `Check 2` before `Check 10`. `store.ts` already orders bots with a module-level `Intl.Collator('en')`.
- **The renderer sorts too.** `sortedTriggers` in `triggersModel.ts` sorts what the Triggers tab receives with the same comparator, so a desktop talking to an older server still holds rows still. Sorting at most 50 triggers per read costs nothing.

No security or process boundary is crossed: the comparator is a pure function in the shared protocol package, the Electron/renderer split is unchanged, and the redacting inspection tool is left alone.

## Risks / Trade-offs

- [Renaming moves a row] → Expected: the order is by name, and the spec says so.
- [The renderer's sort is masked by a sorting server in tests] → The `triggersModel` unit test feeds `sortedTriggers` unsorted input, and the panel renders only through it.
