## ADDED Requirements

### Requirement: A dialog outside a page lays out its form as a pane does

The design system SHALL offer a hand-built dialog's backdrop a way to have its
parts measure the backdrop as a page and the dialog's box as a pane. A card of
fields and choices in such a dialog SHALL look as it does in a pane of that width.

#### Scenario: A form card in a wide dialog

- **WHEN** a dialog narrower than 480px is shown over a page at least 600px wide
- **THEN** its fields and choices are bordered controls under their labels
