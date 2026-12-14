## ADDED Requirements

### Requirement: Markdown preview hides HTML comments

A rendered Markdown preview SHALL display nothing for an HTML comment, in block or inline position, and SHALL render the content around it as normal. Other raw HTML SHALL keep the preview's sanitized rendering, and a comment inside code SHALL remain code.

#### Scenario: Block and inline comments
- **WHEN** previewed Markdown contains a comment on its own lines, a multi-line comment, or a comment inside a paragraph
- **THEN** the comment is not displayed and the surrounding content renders

#### Scenario: Text after a comment on the same line
- **WHEN** a line starts with a comment followed by text, such as `<!-- note --> visible`
- **THEN** the text is displayed and the comment is not

#### Scenario: Comment inside code
- **WHEN** a comment appears in a fenced code block or inline code span
- **THEN** it is displayed as code
