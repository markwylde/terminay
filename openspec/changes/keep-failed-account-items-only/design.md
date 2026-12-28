## Context

`ForgeListController` merges a refresh's answer with the items on show. The server sends one outcome per source and origin, plus one with an empty origin when a source cannot list its accounts.

## Goals / Non-Goals

**Goals:** keep exactly the items whose account did not answer.

**Non-Goals:** changing outcomes on the server, or Load more.

## Decisions

- An old item is kept when a failed outcome has its source id and either its reference's origin or no origin (absent or empty). Removing duplicates by item identity alone would still keep items closed on the working account.
- An item the answer already holds is not kept as well: an account can answer part of a page and then fail.
- A list that keeps items does not report that no account is set up, which the server does when the only source cannot list its accounts.

No security or architectural boundary is crossed: this is renderer-side display state.

## Risks / Trade-offs

- [An item's origin differs from its account's origin] → The server asks each stream by account origin, and `validateForgePage` drops any item whose reference origin differs from it.
- [`staleSince` is one time for the whole list] → When accounts fail in turn it can name an older load than the kept items' own, which errs toward "out of date".
