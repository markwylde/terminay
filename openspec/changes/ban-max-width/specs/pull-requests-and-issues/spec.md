## MODIFIED Requirements

### Requirement: Home detail preview width bounds

A width the user sets SHALL be at least 280 pixels, with no maximum of its own,
and the chosen width SHALL be 380 pixels until the user sets one. The preview SHALL be drawn at the
chosen width reduced so that the list keeps at least 320 pixels, and never
narrower than 280 pixels; a remembered width below 280 pixels SHALL be
drawn at 280. Drawing narrower SHALL NOT change the chosen width.

#### Scenario: The width is bounded

- **WHEN** the user drags the separator to less than 280 pixels, or as far left as
  it goes in a Home area 1,600 pixels wide
- **THEN** the preview stops at 280 pixels, or at 1,280 pixels with the list at 320

#### Scenario: The list keeps its room

- **WHEN** the chosen width is 720 pixels and the Home area is 900 pixels wide
- **THEN** the preview is drawn 580 pixels wide and the list keeps 320 pixels

#### Scenario: The chosen width returns when there is room

- **WHEN** the chosen width is 720 pixels, the Home area narrows to 900 pixels,
  and then widens to 1,400 pixels
- **THEN** the preview is drawn 580 pixels wide and then 720 pixels wide
