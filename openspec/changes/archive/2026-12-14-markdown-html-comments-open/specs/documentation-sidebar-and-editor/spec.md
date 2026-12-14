## ADDED Requirements

### Requirement: Raw HTML markup in Markdown opens and round-trips

The Document view SHALL open a Markdown document containing HTML comments, declarations, CDATA sections or processing instructions, anywhere in the document, without a parser error. Each piece of such markup SHALL appear as a read-only placeholder showing its source as inert text, and saving SHALL write it back exactly as it was read. HTML tags that MDX accepts SHALL open as rich JSX.

#### Scenario: Opening a document with an HTML comment
- **WHEN** a user opens a `.md` file containing `<!-- a comment -->` in the Document view
- **THEN** the document renders without a parser error and the comment appears as a read-only placeholder showing its text

#### Scenario: Inline, indented, nested and multi-line comments
- **WHEN** a document contains a comment inside a paragraph, list item, quote or table cell, an indented comment, or a comment that spans several lines
- **THEN** the document opens without a parser error

#### Scenario: Other markup MDX cannot parse
- **WHEN** a document contains `<!DOCTYPE html>`, a CDATA section, or a processing instruction
- **THEN** the document opens without a parser error and the markup is shown as a placeholder

#### Scenario: An unclosed comment inside a paragraph
- **WHEN** a paragraph contains, after other text, `<!--` or `<!` with no valid end
- **THEN** the document opens without a parser error and the characters are kept as text

#### Scenario: A comment straight after a tag
- **WHEN** a line starts with an HTML tag and has a comment straight after a tag, such as `<p align="center"><!-- logo -->Hello</p>`
- **THEN** the document opens without a parser error and that HTML is kept as one raw placeholder, through its closing tag

#### Scenario: Markup CommonMark rejects at the start of a line
- **WHEN** a line starts with `<!` or `<?` that is not a valid comment, declaration, CDATA section or instruction, such as `<!- note ->`
- **THEN** the document opens without a parser error and the line is kept as a raw placeholder

#### Scenario: A comment inside formatting
- **WHEN** a comment sits inside emphasis, strong text, strikethrough or an inline tag
- **THEN** saving keeps the formatting around it as it was read

#### Scenario: Markup is inert
- **WHEN** a comment contains HTML such as `<script>`
- **THEN** the placeholder shows it as text and nothing in it is rendered or run

#### Scenario: Code stays code
- **WHEN** an HTML comment appears inside a fenced code block or an inline code span
- **THEN** it remains part of the code, not a placeholder

#### Scenario: Saving keeps the markup unchanged
- **WHEN** a user edits a document that contains such markup, including a comment whose text looks like an HTML tag or an autolink, and the document is saved
- **THEN** every piece of markup is written back byte-for-byte

#### Scenario: Tags open as rich JSX
- **WHEN** a document contains HTML tags MDX accepts, such as `<details>` with `<summary>` or an inline `<kbd>`
- **THEN** they open as rich JSX
