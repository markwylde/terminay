# ADR-0225: Nothing caps a width

Status: accepted, supersedes ADR-0171 and ADR-0214 in part
Date: 2026-12-20
Supersedes: ADR-0171 and ADR-0214 (which jobs a docs-only change runs; the classification, the gate, the allow-list and the every-change validation continue)

## Context

Forms stopped at 640px, lists at 960px, launch pages sat in a centred column and a bot's checklist ended before its message did. A person who widened a window got empty space. Design rules 20 and 23 asked for this, so each fix was followed by a new cap.

The owner banned `max-width` on 2026-12-20, on every device, with no exceptions.

## Decision

Nothing caps a width. Content fills its pane.

- Source has no `max-width`, `max-inline-size`, maximum-width utility class, or width written with `min()`, `clamp()` or `fit-content()` around a length. `max-width: 100%` and `none` are banned with the rest, so nobody has to judge which caps are harmless.
- A breakpoint is written as a range: `(width <= 599px)`.
- Text is cut, and a picture shrinks, by its box: a block, or a flex or grid item with `min-width: 0`.
- A dialog, a menu or a toast has a width and shrinks with its window. A resizable pane has a minimum, and stops where its neighbour reaches its own.
- A CI job, `width-caps`, fails on any cap and keeps no list of allowed files. It waits on nothing, installs nothing, has a five-minute limit and runs on every change. A docs-only change therefore runs four jobs: the change detector, the specification checks, the every-change validation and this one.

## Consequences

- Lines of prose are as long as the pane is wide. The reader narrows the pane.
- A cap cannot come back through a new screen, a copied style or an agent reading an old rule.
- Heights are not affected.
- Limits that are not layout, such as the size of a remote screen in the protocol, are not affected.
