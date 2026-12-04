## Why

A bot's Chat view always shows its right-hand column: the context rail, or the
thread panel while a thread is open. Someone reading a long conversation cannot
give the chat more room. A project tab already has a trailing "Toggle file
explorer" button for its sidebar; a bot tab has nothing like it (issue #826).

## What Changes

- A bot tab's wide header gains a trailing sidebar toggle after the Chat /
  Configure switch. It is the bare panel-right icon, spoken and titled
  "Toggle sidebar", pressed while the context rail is shown, and drawn like the
  project tab bar's sidebar toggle.
- Pressing it hides or shows the context rail and its resize separator; the
  chat column takes the freed width.
- The choice is remembered on the device, shared by every bot tab, and
  survives switching bots, switching tabs, and a relaunch. It never travels to
  a server.
- A thread still opens its thread panel whether the rail is hidden or shown.
  While a thread is open the toggle is not shown (the panel has its own
  Close); closing the thread returns to the remembered choice.
- The toggle is shown only in Chat mode, and only in the wide header. Under
  600px the rail is never shown, so the compact header's menu gains nothing.
- The design system gains a `SidebarToggle` component and records one new
  exception to rule 35: a sidebar toggle may be a bare icon, beside the column
  it shows. Mark Wylde approved this exception for this change. The rule text,
  the visual guide, the terminay-ui skill and the UI adherence reviewer's
  prompt all name it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: bot tabs gain a remembered toggle for the Chat view's
  context rail, with defined behaviour around threads, Configure and narrow
  pages. "Bot tabs" says the rail can be hidden, and "Bots rail in a narrow
  window" states the page-width line (under 600px) the product already draws
  by, which the toggle follows.

## Impact

- `packages/design-system`: new `SidebarToggle` in `src/buttons.tsx`, its
  styles, a kitchen sink entry, rule 35's text, the visual guide's list of
  exceptions and a test that keeps them; the terminay-ui skill (both copies)
  and `scripts/ui-adherence/review.mjs`.
- `src/workspace/bots/BotTab.tsx`, `BotChat.tsx`: the header toggle, and the
  rail hidden on demand.
- `src/workspace/localViewState.ts`: a device-local remembered flag, with a
  hook that keeps every bot tab in the window, and other windows on the
  device, in step.
- Tests: `scripts/local-view-state.test.mjs` for the flag, `e2e/bots.spec.ts`
  for the toggle, threads and persistence across a relaunch.
- Renderer-only. No protocol, server, or Electron change.
