# ADR-0186: Home collection pages share one frame and one view vocabulary

Status: accepted
Date: 2026-12-06
Supersedes: none

## Context

Home's Tabs, Bots, Workflows, Pull requests and Issues pages each show a collection of things. Each grew its own header controls, filters and layout, so the same control lived in a different place on every page, and only Tabs let a user choose how items were arranged. More collection pages will come: every new kind of thing a workspace tracks wants one.

## Decision

Every wide Home collection page is built from one frame of design-system parts:

- a `PageHeader` with its count, naming what needs the user as a link, and one row of controls: a bare Search toggle, **Filter**, **Display**, then the page's own actions;
- **Filter**, a panel holding everything that narrows the items, each choice counted;
- **Display**, a panel holding everything about how items are drawn: Layout (the views) first, then Group, Sort and what each item shows;
- a `CollectionBar` under the header, drawn only while search is open or a filter is on, holding the search and one removable chip per filter;
- `GroupHead` headings where groups fold.

Items are drawn in views named from one closed set: List, Grid, Stack, Columns, Board, and Tabs' Projects. List is rows under column headings, never a table element. A page declares which views it offers and its default. The user's choice is device-local presentation state, falls back silently to the default, and is never written to server-owned state.

Alternatives considered:

- **A data-owning `CollectionPage` component.** Rejected: the pages' models and item renderers differ too much, and a frame of slots keeps each model where it is.
- **Search and filters always on, in a card under the header.** Built first and rejected on review: it spent two rows of every page saying that everything was shown.
- **Per-page free naming of views.** Rejected: names drift and users re-learn each page.

## Consequences

- A new collection page is a choice of views plus slots in the frame, not a new layout.
- A control is found in the same place on every page, and moving one is a change to the shared parts, reviewed once.
- Pages keep their own item renderers where they need them: bot cards, workflow columns, the dashboard board.
- Phone layouts are outside this decision.
- Adding a view name is an architectural change and needs a new ADR.
