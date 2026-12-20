## Why

The "Bot image ready" notice looks broken (#1324). On a bot's page it stops at a fixed width partway across, while the header, chat and sidebar around it run on, and its ground starts 12px in from the pane's edge with rounded corners. Rules 1, 3 and 20 of the design system ask for a band that takes its pane's width with its contents on the rulers.

The notice is built from `Row`, which is a line in a list: from 600px it hangs 12px outside the ruler and stops at 984px. Every other notice in the same place is a `Banner`, which spans its page.

## What Changes

- The build notice (running, ready, failed and interrupted) spans its page from edge to edge. Its dot and words start on the left ruler and its chevron ends on the right one, at every width and on every surface that shows it.
- The shared `Banner` can be pressed to open what it tells of, on one line with a chevron, and can carry a Dismiss control.
- At rest the notice takes the ground every other page notice has, in place of a row's. Its own row styling in `bots.css` is removed.
- What the notice says, when it shows, what opens, and how it is dismissed or retired stay the same.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `design-system`: a banner can open what it tells of, and such a banner can be dismissed.
- `bot-image-build-progress`: the compact build banner spans its page and sits on its rulers.

## Impact

- `packages/design-system/src/states.tsx`, `packages/design-system/src/styles.css`, the kitchen sink's States entry, and the `terminay-ui` skill's component table.
- `src/workspace/bots/BotBuildProgress.tsx`, `src/workspace/bots/bots.css`.
- Tests: `e2e/bots.spec.ts`, `e2e/design-system.spec.ts`, `packages/design-system/test/states.test.mjs`.
