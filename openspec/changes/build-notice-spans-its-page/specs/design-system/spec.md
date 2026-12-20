## ADDED Requirements

### Requirement: A banner can open what it tells of
A banner SHALL be able to open what it tells of when it is pressed. The whole band SHALL be the target, for pointer and keyboard, and SHALL show focus. It SHALL NOT be a live region unless its caller asks for that. The kitchen sink SHALL show it.

#### Scenario: Pressing beside the words
- **WHEN** a user presses the band away from its title, or focuses it and presses Enter
- **THEN** what it tells of opens

#### Scenario: Changing words
- **WHEN** a banner that opens something is given no role
- **THEN** it is not a live region, while a banner that opens nothing is still a status

### Requirement: A banner that opens something is one line across its page
A banner that opens something SHALL span its page from edge to edge with square corners at every width. It SHALL be one line as tall as a one-line row for the pointer in use. A title that does not fit SHALL be cut with an ellipsis and stay whole in the accessible name. It SHALL end in a right chevron on the right ruler.

#### Scenario: A wide page
- **WHEN** such a banner is shown on a page 1280px wide with a mouse
- **THEN** its ground reaches both edges, its mark starts 24px and its title 52px from the left edge, its chevron ends 24px from the right edge, and it is 36px tall

#### Scenario: A phone
- **WHEN** such a banner is shown on a page 390px wide under touch
- **THEN** its ground reaches both edges, its mark starts 16px and its title 44px from the left edge, its chevron ends 16px from the right edge, and it is 48px tall

#### Scenario: No mark
- **WHEN** such a banner has no mark
- **THEN** its title starts on the left ruler

#### Scenario: A long title
- **WHEN** the title is longer than the band
- **THEN** it is cut on one line, the page does not scroll sideways, and the button's name is the whole title

### Requirement: A banner that opens something can be dismissed
A banner that opens something SHALL be able to carry a Dismiss control before its chevron, reached from the keyboard after the band. Pressing Dismiss SHALL NOT open what the banner tells of.

#### Scenario: Dismissing
- **WHEN** a user presses Dismiss on such a banner
- **THEN** its caller is told it was dismissed and nothing opens
