## Context

`.bots-msgs` is the transcript's scroller, with `padding: 20px var(--tds-g)` (16px top and bottom under 600px). The band is its first child, `position: sticky; top: 0`, with `margin: -20px -var(--tds-g) 0` so it starts at the scroller's border edge. In Chromium a sticky box's constraint rectangle is the scroller's padding box inset by its padding, so `top: 0` holds it 20px below the scroller's top once the user scrolls. A harness probe measured the band 20px below the scroller at every scroll position.

## Goals / Non-Goals

**Goals:**
- The band meets the header at every scroll position and width, with nothing visible above it.
- One control: the band's words.
- A written rule both a person and the reviewer can cite.

**Non-Goals:**
- A shared design-system part for pinned notices. There is one today; a second is the time to extract it.
- Changing which thread opens, or how opening clears the new mark.

## Decisions

1. **Offset by the scroller's padding, from one property.** `.bots-msgs` sets `--bots-msgs-pad` (20px, 16px under 600px) and uses it for its block padding. The band uses `top` and `margin-top` of minus that value. Alternatives: move the padding to an inner wrapper (touches every transcript selector and the scroll-follow code) or put the band outside the scroller (it would then shrink the scroller and change scroll anchoring). Rejected as larger changes for the same result.

2. **The band is a `div role="status"` holding one `button`.** The live region announces the count as before. The button's name is the count, so assistive technology hears what it does. Alternative: make the button itself the live region. Rejected: a button's content is presentational, and some screen readers do not announce changes in it.

3. **Mark all read goes, not moves.** Clear all unreads in the bot's menu does the same, and the band is not the only way to it. Keeping two copies is what rule 63 forbids.

4. **Rule 63 is new, added at the end.** Rule 3 covers edges on the ruler and rule 30 the kinds of button. Neither says a pinned notice is flush or that a notice which leads somewhere is its own control. Adding at the end renumbers nothing, so every cited number keeps its meaning. Its check is "test": `scripts/bots-ui.test.mjs` measures the band against the scroller at four scroll positions.

## Risks / Trade-offs

- [The band's words look like plain text and may not read as pressable] → It has a hover fill and a visible focus ring, and the dot and bold weight set it apart from the transcript; the rule's picture shows the pattern.
- [Another scroller with its own padding repeats the gap] → Rule 63 names it, and the UI adherence review can now cite it.

## Migration Plan

Renderer only; ships with the workspace UI bundle. Rollback is a revert.

## Open Questions

None.
