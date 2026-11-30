## ADDED Requirements

### Requirement: Shared parts follow the system's light or dark setting
The shared parts SHALL take their colours from tokens that have a light value and a dark value, chosen by the system's colour setting. In both, body text, secondary text, links and error text SHALL have at least 4.5:1 contrast on the page, row, overlay and selected grounds, and a field's line at least 3:1. Sizes, spacing and layers SHALL be the same in both.

#### Scenario: A light system
- **WHEN** the system colour setting is light
- **THEN** shared pages, rows and overlays have light grounds and dark text

#### Scenario: A dark system
- **WHEN** the system colour setting is dark
- **THEN** shared pages, rows and overlays have dark grounds and light text
