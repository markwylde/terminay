## ADDED Requirements

### Requirement: A pinned notice is flush and its words lead
A notice pinned over a scrolling list SHALL sit flush against the top of the list's visible area, with no gap through which the list shows above it, and SHALL span the list's full width at every scroll position and width. When the notice leads to one place, the notice's own words SHALL be its control, and it SHALL NOT carry a separate Open button. An action that only repeats one in the page's menu SHALL NOT be shown beside it.

#### Scenario: Scrolled part way
- **WHEN** a list with a pinned notice is scrolled part way down
- **THEN** the notice's top edge meets the top of the list's visible area and no list content shows above it

#### Scenario: A notice that leads somewhere
- **WHEN** a pinned notice says what is waiting and pressing it would show that
- **THEN** its words are the one button, and no Open or second action sits beside them
