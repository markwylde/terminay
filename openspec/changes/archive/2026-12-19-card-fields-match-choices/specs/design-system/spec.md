## ADDED Requirements

### Requirement: A field in a card is the same box as a choice
In the light palette, a text, number or multi-line field in a card SHALL, at rest, have the same ground, line and corners as a choice's box, at every pane width. In the dark palette, including on a surface held dark, it SHALL have the dark page's ground with a choice's line and corners. The shared field style SHALL decide this, and no page SHALL set the ground of a field in a card itself.

#### Scenario: Settings on a light system
- **WHEN** a Settings page with choices, number fields, text fields and multi-line fields is shown on a light system in a pane at least 600px wide
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: Settings on a light phone
- **WHEN** the same page is shown in a pane narrower than 600px on a light system
- **THEN** each field is a white box with the border and corner radius a choice's box has in a wide pane

#### Scenario: A narrow pane in a wide page
- **WHEN** a card with choices and fields is shown on a light system in a pane under 480px wide beside a list
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: A page held dark on a light system
- **WHEN** New automation is shown in the workspace on a light system
- **THEN** its fields have the dark page's ground, with the border and corner radius of a choice's box in the dark palette

#### Scenario: A dark system
- **WHEN** a card of settings is shown on a dark system, in a wide or a phone pane
- **THEN** its fields have the dark page's ground, with the same border and corner radius as a choice's box
