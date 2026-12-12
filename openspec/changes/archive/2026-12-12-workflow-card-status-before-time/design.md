## Context

`WorkflowCard` in `WorkflowsHome.tsx` builds the line under a Stack card's title as one leading text span ("Alpha · 20m elapsed · ") followed by `WorkflowStripNow`, the current steps in words. `.workflows-home__where` is a flex row; the leading span does not shrink and `.workflow-strip-now` grows and shortens with an ellipsis.

## Goals / Non-Goals

**Goals:** status before elapsed time on a Stack card; the time sits directly after the status in the line's own type and baseline; the time never shortens before the status does.

**Non-Goals:** changing List, Columns, the widgets or the narrow page; changing how the time is measured or worded.

## Decisions

1. **Order: project, status, time.** The project stays first where the card shows it, because it says which card this is, as the title does. The status and time swap. A finished workflow's time keeps its wording, "finished in 30m".
2. **The time is its own span after the steps.** `.workflow-strip-now` stops growing (`flex: 0 1 auto`) so the time follows the steps' last word instead of being pushed to the card's trailing edge, and the time span (`.workflows-home__elapsed`) does not shrink, so on a narrow card the steps take the ellipsis. The time span keeps its leading " · " with `white-space: pre`, since a flex item drops leading collapsible spaces. The project span gets its own class, `.workflows-home__where-project` (the Columns eyebrow already owns `.workflows-home__project`), in place of the `> span:first-child` selector: grouped by project, the steps are the first child and that selector would stop them shrinking. The row aligns its items on the baseline. The time takes `.workflow-strip-now`'s muted colour and size, the line's own; active step titles keep their bold running or alert colour. Alternative considered: one string for the whole line. Rejected because active steps keep their emphasis, which needs `WorkflowStripNow`'s markup.
3. **No boundary is crossed.** The words are already in the client and are drawn as text nodes.

## Risks / Trade-offs

- [Long current steps hide more of themselves behind the ellipsis, as the time now keeps its room] → expanding Steps shows each step on the card's map, and the terminal's workflow panel shows them in full.
- [A long project name still takes its room before the steps] → unchanged from today; the project does not shrink, as before.
