## ADDED Requirements

### Requirement: Workflows ends on its header's trailing edge
From 600px, the Workflows section's header controls, its group summaries in every layout, and the content of its cards in Stack SHALL end on one trailing edge, the page's 24px edge, as their words start on its leading edge. Tiles that scroll sideways in Columns are measured at their leading edge only.

#### Scenario: A card in Stack
- **WHEN** Home's Workflows section shows a workflow as a card in Stack in a window at least 600px wide
- **THEN** the Display button, each group's summary, and the card's content, status and Steps end on one line

#### Scenario: Grouped rows of tiles
- **WHEN** the section is grouped by project and laid out as Columns in Rows in a window at least 600px wide
- **THEN** each group's summary ends on the same line as the Display button
