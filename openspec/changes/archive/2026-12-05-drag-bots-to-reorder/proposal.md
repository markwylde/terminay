## Why

The Bots list in Home's sidebar is always sorted by name, so the bots someone
uses most can sit at the bottom and there is no way to move them (issue #900).
Users expect to drag a bot to where they want it and find it there next time,
on every device.

The server has no notion of bot order: the bot store keeps bots in whatever
order they were last saved, and every list in the workspace sorts by name.

## What Changes

- The server keeps an order for its bots. A new bot joins at the end; editing,
  enabling or disabling a bot, or changing its triggers, environment or
  memories keeps its place; deleting one closes the gap.
- A new `bots.reorder` command takes the server's complete list of bot ids in
  their new order and stores it. It is refused when the list is not exactly the
  server's current bots, and it needs the same authority as editing a bot.
  Clients learn of the change through a new `bots.reordered` event. A server
  that serves both advertises the `bots.order.v1` capability.
- In Home's sidebar the user can drag a bot row to a new place, or move the
  focused row with Alt+Arrow Up/Down. The move shows at once and is saved on
  the server; if the server refuses it, the list returns to the server's order
  and the sidebar says so.
- The Home sidebar, the Bots section and the phone Bots page list bots in the
  server's order. Lists that rank bots (the Home overview's Bots widget by
  activity, the @-mention picker by match) break ties by that order instead of
  by name. With several servers attached, each server's bots stay together,
  and a bot moves only among its own server's bots.
- A server without `bots.order.v1` keeps today's behaviour: its bots are listed
  by name and cannot be dragged.
- Bots that existed before this change keep the name order they are shown in
  today the first time the upgraded server reads them.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: adds the bot order the server keeps, the reorder command,
  its event and capability, and which bot lists follow the order.
- `workspace-dashboard`: adds dragging and keyboard reordering of bots in Home's
  sidebar, how a refused reorder is shown, and that the sidebar's bot rows
  follow the server's order.

## Impact

- `packages/protocol/src/bots.ts`, `compatibility.ts`: `bots.reorder`,
  `bots.reordered`, `bots.order.v1`.
- `packages/server-core/src/botService/store.ts`, `service.ts`,
  `botProtocol.ts`; `packages/server-core/src/capabilities.ts` and
  `composition.ts`: stored order, in-place save, reorder, capability, event.
- `packages/client-core/src/bots.ts`: `reorder()` and `watchOrder()`.
- `src/workspace/useGripReorder.ts`: drop the click swallow when no click
  follows, reset drag state on unmount.
- `src/workspace/bots/BotsSidebarList.tsx`, `useServerBots.ts`, `botsModel.ts`,
  `mentionPicker.ts`, `src/workspace/homeOverviewItems.ts`, sidebar CSS.
- Tests: server-core bot store and composition tests, client-core bots tests,
  renderer model tests, `e2e/bots.spec.ts`.
- An older client attached to an upgraded server ignores the new event and
  keeps sorting by name until it is updated.
