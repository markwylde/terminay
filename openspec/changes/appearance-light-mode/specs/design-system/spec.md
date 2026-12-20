## MODIFIED Requirements

### Requirement: Shared parts follow the system's light or dark setting
The shared parts SHALL take their colours from tokens with a light set and a dark set. A document or subtree that states an appearance SHALL use that set; one that states none SHALL follow the system's colour setting. In both, body text, secondary text, links and error text SHALL have at least 4.5:1 contrast on the page, row, overlay and selected grounds, and a field's line at least 3:1. Sizes, spacing and layers SHALL be the same in both.

#### Scenario: A light system
- **WHEN** the system colour setting is light and the document states no appearance
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A dark system
- **WHEN** the system colour setting is dark and the document states no appearance
- **THEN** shared pages, rows and overlays have dark grounds and light text

#### Scenario: A stated light appearance
- **WHEN** the document states a light appearance on a dark system
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A stated dark appearance
- **WHEN** the document states a dark appearance on a light system
- **THEN** shared pages, rows and overlays have dark grounds and light text

### Requirement: A surface can be held dark
The package SHALL offer a surface that keeps the dark palette whatever the appearance, for content that is dark by nature. The menus, sheets and confirmations opened from inside it SHALL be dark too. Parts outside it SHALL keep following the appearance.

#### Scenario: A light system
- **WHEN** the appearance is light and a page is inside a dark surface
- **THEN** the page, its cards, and the menu and confirmation it opens use the dark palette

#### Scenario: Beside the surface
- **WHEN** another page in the same window is outside the dark surface and the appearance is light
- **THEN** it uses the light palette

### Requirement: A field in a card is the same box as a choice
In the light palette, a text, number or multi-line field in a card SHALL, at rest, have the same ground, line and corners as a choice's box, at every pane width. In the dark palette, including on a surface held dark, it SHALL have the dark page's ground with a choice's line and corners. The shared field style SHALL decide this, and no page SHALL set the ground of a field in a card itself.

#### Scenario: Settings on a light system
- **WHEN** a Settings page with choices, number fields, text fields and multi-line fields is shown in the light palette in a pane at least 600px wide
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: Settings on a light phone
- **WHEN** the same page is shown in a pane narrower than 600px in the light palette
- **THEN** each field is a white box with the border and corner radius a choice's box has in a wide pane

#### Scenario: A narrow pane in a wide page
- **WHEN** a card with choices and fields is shown in the light palette in a pane under 480px wide beside a list
- **THEN** each field has the same white ground, border and corner radius as a choice's box

#### Scenario: A page held dark on a light system
- **WHEN** New automation is shown in the workspace with the Dark appearance on a light system
- **THEN** its fields have the dark page's ground, with the border and corner radius of a choice's box in the dark palette

#### Scenario: A dark system
- **WHEN** a card of settings is shown in the dark palette, in a wide or a phone pane
- **THEN** its fields have the dark page's ground, with the same border and corner radius as a choice's box
