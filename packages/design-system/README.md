# @terminay/design-system

Terminay's shared UI: tokens, components, formatters, and the 65 rules they follow.

- `npm run design-system` (from the repository root) opens the kitchen sink on port 5199: every component in every state, at any width, with touch sizes and rulers.
- `rules/` holds the rules, one chapter per file. Each rule has a do, a don't and what checks it.
- `kitchen-sink/public/guide.html` is the same rules drawn as pictures.
- `.agents/skills/terminay-ui` tells an agent which chapter to read and which component to use.

## Using it

```tsx
import '@terminay/design-system/styles.css';
import { DesignRoot, Page, PageHeader, Row, Section } from '@terminay/design-system';

<DesignRoot>
	<Page>
		<PageHeader title="Recordings" />
		<Section title="Today">
			<Row title="Deploy" detail="4m" end="next" onPress={open} />
		</Section>
	</Page>
</DesignRoot>;
```

`DesignRoot` holds menus, sheets and dialogs. `Page` sets the left edge and decides the layout from its own width, so the same screen works in a phone, a pane and a wide window.

A menu, dropdown or popover that a button opens bleeds into that button (rule 27). Its edge meets the button's edge, one side lines up with the button, and the button takes its fill, so the two read as one shape. Never draw a caret, border arrow or pointer at the button, and never leave a gap. Build it on `MenuButton` or `Choice`, or for any other content on `Popup` with `anchor` (and `kind="panel"` for a card, list or form). `Popup` places the panel, marks the button `data-joined`, and shows a sheet under 600px. A panel placed under a button by hand, or a point menu fed a button's position, is the floating card this rule forbids. Right-click and long-press menus open at the pointer instead.

A hand-built dialog is outside every page, so its parts would keep their phone looks. Give its backdrop `tds-dialog-host`: the parts then measure the backdrop as a page and the dialog's box as a pane, and the box gets the page's insets. Give the backdrop no inline padding (space the box with its margin) and the box its own width.

## Adding a component

1. Write it in `src/`, export it from `src/index.ts`, style it in `src/styles.css` with `--tds-*` tokens only.
2. Give it a kitchen sink entry in `kitchen-sink/entries.tsx`. A test fails without one.
3. If it starts on the left edge, add it to the ruler in `e2e/design-system.spec.ts`.

## Tests

- `npx turbo run test:ci --filter=@terminay/design-system`: formatters, token contrast, rules against the guide, kitchen sink coverage, the skill.
- `npm run test:e2e -- e2e/design-system.spec.ts`: left edges and sizes from 320 to 1440px with touch and a mouse, menus, choices, confirmations and toasts from the keyboard.
