## Why

In the New bot dialog on a desktop window, the Agent dropdown is a 20px sliver of
text at the end of its row, with no box, and its open list is just as narrow
(about 106px), wrapping "Claude Code" over two lines (issue #1604). It looks like
a different control from the Agent dropdown on a bot's Agent tab.

Both are the design system's `Choice`. Its wide look is chosen by container
queries on a page and its pane, and the dialog is outside both, so it always takes
the phone look. The dialog's Name field takes the phone size for the same reason.

## What Changes

- Where the Bots page is at least 600px wide, the New bot dialog's choices and
  fields are boxes a control tall under their labels, as a settings card draws
  them in a narrow pane. Narrower, they stay as they are.
- The design system gains one class for a hand-built dialog's backdrop, so the
  dialog measures as a pane of a page.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminay-bots`: the New bot dialog draws its controls for the page's width.
- `design-system`: a dialog outside a page can lay its form out as a pane does.

## Impact

`packages/design-system/src/styles.css` and `README.md`,
`src/workspace/bots/NewBotDialog.tsx` and `bots.css`, `e2e/bots.spec.ts`. No
data, protocol or saving change.
