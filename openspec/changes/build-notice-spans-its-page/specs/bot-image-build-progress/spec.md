## ADDED Requirements

### Requirement: The build banner spans its page
On every surface that shows it, and in every build state, the build banner SHALL take the full width of the page or pane that holds it, with square corners. Its status dot and words SHALL start on that page's left ruler and its chevron SHALL end on the right one.

#### Scenario: The ready notice on a wide page
- **WHEN** a build has completed and a bot's page or the Bots page is shown in a window 1280px wide
- **THEN** the "Bot image ready" notice's ground reaches both edges of that page, its dot starts 24px and its words 52px from the left edge, and its chevron ends 24px from the right edge

#### Scenario: The ready notice on a phone
- **WHEN** the same notice is shown at 390px wide
- **THEN** its ground reaches both edges, its dot starts 16px and its words 44px from the left edge, and its chevron ends 16px from the right edge

#### Scenario: The ready notice in Settings
- **WHEN** Settings › Bots shows the notice beside the settings sidebar
- **THEN** its ground reaches both edges of the pane and its contents are on the pane's rulers

#### Scenario: A failed build
- **WHEN** a build has failed, so its notice has no Dismiss control
- **THEN** the notice spans its page and its chevron ends on the right ruler
