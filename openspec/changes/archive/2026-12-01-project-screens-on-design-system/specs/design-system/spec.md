## ADDED Requirements

### Requirement: A banner can offer two ways out
A banner SHALL be able to offer a second action beside its first. Both SHALL be buttons with words, reachable from the keyboard, and the banner's text SHALL wrap before either button is cut off.

#### Scenario: A file changed on disk
- **WHEN** a banner says a file changed on disk while it had unsaved edits
- **THEN** it offers Reload from disk and Keep local edits as two buttons
