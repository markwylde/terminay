# ADR-0219: Settings collections open one level at a time

Status: accepted, supersedes ADR-0075 in part
Date: 2026-12-18
Supersedes: ADR-0075 (rule 2's presentation of a collection as "sidebar, list column, and detail"; every other rule of ADR-0075, as already amended by ADR-0115, continues)

## Context

ADR-0075 gave every Settings collection a list column beside its detail, so with the Settings sidebar a wide window showed three panes. The design system's rule 22 says Settings has no third pane: something opened inside a section replaces it, with a back link. Rule 42 says an empty list is one whole-page empty state. Settings › Servers, Macros, Workflows and Extensions broke both (#1327), and each empty collection said it was empty twice.

## Decision

A Settings collection still declares a list model, an add action and an item renderer (ADR-0075 rule 2's category module), but the Settings shell presents it one level at a time at every width: the list fills the section beside the sidebar; an opened item replaces it, titled in the page header with a back link naming the category. The add action, and an opened item's controls, sit in the page header. An empty collection is one empty state filling the section. The shell owns this, so a category cannot lay out panes of its own.

## Rejected alternatives

- **Keep the list beside its item from a wide width.** That is the third pane rules 10 and 22 forbid inside Settings.
- **Build the categories on the design system's `ListDetail`.** It puts the list and its item side by side from 600px, the same third pane.
- **Repeat the add action as a button in the empty state.** Two identical buttons on one screen; the empty sentence names the header's action instead.

## Consequences

- Moving between items costs a back press; the list keeps its filter and selection.
- A new collection category gets the layout for free and cannot add a third pane.
- A collection saved with its own Save keeps its pending change set, its Save and Discard, and its errors reachable from the list as well as from an item.
- Collections outside Settings, with no sidebar beside them, keep the design system's list beside its detail (rule 10).
