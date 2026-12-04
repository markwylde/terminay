## Context

`WorkflowColumn` draws its header as a flex row: a summary column (eyebrow, label, name, terminal, progress) and a `Button` "Open" that is `flex: none`. The button's width is taken from the summary all the way down. The label is a `<span class="workflow-name">`. While narrow, `.workflows-home__open` gets a 36px minimum height to meet "Touch-sized controls on a narrow width".

## Goals / Non-Goals

**Goals:** give the label the header's full width; open the terminal by activating the label, with the same reach for mouse, touch, and keyboard.

**Non-Goals:** changing what opening does, the phone detail page's Open terminal button (`WorkflowsCompactPage` does not render `WorkflowColumn`), the workflow panel, or the Home widgets.

## Decisions

1. **The label is the design system's `Button` with `kind="quiet"`.** That gives a native button: it takes focus, activates on Enter and Space, gets the system's focus ring (rule 25), and has a hit height of `--tds-hit` (32px with a mouse, 44px with touch, rule 37). The button takes only its text's height, so the header does not grow, and a transparent layer centred on it provides that hit area. Using the system's `Button` means no hand-styled `<button>`. A class on the column puts back the label's own type style, left-aligned and wrapping, in the strong text colour, and keeps quiet's underline on hover. While narrow, its hit area is at least 36px tall, the minimum the Open button had, and never below `--tds-hit`. Alternatives: a hand-styled `<button>` breaks the component table; a `div` with `role="button"` needs key handling written by hand; making the whole column clickable would break text selection in notes and the Brief disclosure.
2. **The spoken name puts the visible label first.** It is "<label>, open terminal <terminal title>", or "<label>, open terminal" when the label is the terminal's title. The visible text comes first, so a voice-control user can say what they see (WCAG 2.5.3), and the title is not read twice. There is no `title` tooltip: it does nothing on touch and gets read twice. The `data-workflows-home-open` hook moves to the heading, so existing tests and tools keep working.
3. **The affordance needs no hover-only action (rule 24).** The heading is always the control. Hover underlines it, and nothing appears only on hover.
4. **No boundary is crossed.** The heading calls the same `onOpen(row)` the button called, which runs the dashboard's existing activation path. The label is still rendered as a text node.

## Risks / Trade-offs

- [A user may not notice that the title is clickable] → the pointer cursor, the underline on hover, and the spoken name all say so. The owner chose this in the issue.
