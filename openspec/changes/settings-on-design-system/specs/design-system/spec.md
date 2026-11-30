## ADDED Requirements

### Requirement: Shared parts follow the system's light or dark setting
The shared parts SHALL take their colours from tokens that have a light value and a dark value, chosen by the system's colour setting. In both, body text, secondary text, links and error text SHALL have at least 4.5:1 contrast on the page, row, overlay and selected grounds, and a field's line at least 3:1. Sizes, spacing and layers SHALL be the same in both.

#### Scenario: A light system
- **WHEN** the system colour setting is light
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A dark system
- **WHEN** the system colour setting is dark
- **THEN** shared pages, rows and overlays have dark grounds and light text

### Requirement: Settings are grouped in cards
The package SHALL offer a card that groups settings on one ground, with a line between each setting, so that no label or help text sits on the bare page. Under 600px the card SHALL be a band that reaches both edges of the pane, and the pane SHALL NOT keep a scrollbar's width free beside it. From 600px it SHALL be a bordered card with each label and its help at the start of the row and the switch, choice or field at the end; a multi-line text field SHALL take the card's width under its label.

#### Scenario: A phone
- **WHEN** a card of settings is shown in a 390px pane
- **THEN** its ground touches the pane's left and right edges and its help text is on that ground

#### Scenario: A wide pane
- **WHEN** the same card is shown in a 960px pane
- **THEN** it has a border and rounded corners, and each choice's box ends at the card's inner edge
