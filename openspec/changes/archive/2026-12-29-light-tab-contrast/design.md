## Context

Issue #1784 shows faded labels and a close icon on the warm-tinted workspace tab bars. The Docker regression on `70373b7af` reproduced the fade after changing from Dark to Light. On a held transition frame, the active project label measured 1.46:1 and the inactive and active terminal labels measured 2.09:1 and 3.46:1. The inactive terminal close icon also measured below 3:1 after the switch had settled.

## Goals

Make the tab labels and close controls readable from the first Light frame. Retain the joined project band, the terminal chip silhouette, the project's hue, and the selected tab's weight and fill.

## Scope

The two workspace tab strips and their close controls are the product surfaces in this change. The tab label is the project or panel name. Usable labels and enabled close controls carry the contrast contract, including when hovered. The existing selected fill and weight provide the distinction within the joined band.

## Decisions

- Use the Light appearance's strongest dark foreground token (`--tds-strong`, `#101318`) at full opacity for active and inactive tab labels and enabled close icons. Keep the existing fill and label weight as selection cues. Mark selected the stronger foreground for inactive labels and close icons.
- Apply the tab strip, fill, label, and close-control colors in the same paint when appearance changes. Remove color interpolation on the project tab, its fill pseudo-element, the Dockview tab, the panel tab content, and both close controls. Retain existing geometry transitions. This keeps the palette switch in CSS and avoids coordinating a transition-suppression flag with the device appearance clock.
- Keep the existing base mixes for the joined band, active chip, and hover chip. Before mixing the workspace accent, floor its Light OKLCH lightness at 0.68, preserving chroma and hue within the output gamut. Check the ordinary warm tint, black, and a dark chromatic accent on the actual surfaces. A lower mix weight would wash out every accent, including those that already provide enough contrast. Put the lightness bound and any new appearance values in the design-system token sets, including the System fallback. Dark retains the full accent range. The compact breadcrumb hover and dragged project placeholder use the same floored accent as the joined band.
- Resolve presentation in the shared renderer using ADR-0226's existing appearance boundary. Project and terminal colors remain server-owned values. Clarify Rule 51 and its kitchen-sink text so the project-band text contrast applies to whichever foreground the appearance selects.

## Risks and Trade-offs

- More legible close glyphs draw slightly more attention at rest. The distinct selected fill and stronger label establish the visual hierarchy.
- A test of only settled colors would miss the reported fade. The regression samples an actual transition at a controlled time and checks settled Light. Its sample covers the tab ancestors, tab fills, and close controls. Verify the selected-state distinction in Dark as well.

## Reproduction

Run `~/work/terminay-bin/heavy.sh npm run test:e2e -- e2e/workspace-tab-contrast.spec.ts --project=own-app`. On unchanged product code, Playwright reported one failed test with six contrast failures, including the three labels during the switch and the inactive terminal close icon at rest.

## Visual Approval

Mark approved the corrected mockup on 2026-12-29. It uses the strongest dark foreground throughout the light tab strips.
