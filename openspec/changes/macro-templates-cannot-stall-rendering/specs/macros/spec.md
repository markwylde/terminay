## ADDED Requirements

### Requirement: Template rendering cannot stall

Rendering a template and finding its placeholders SHALL be free of catastrophic backtracking, on the server and in the Macros window, so no template text can stall either one: a template at the string limit SHALL be rendered and scanned for inputs well under a second. Within a quoted literal in a branch condition, a backslash SHALL always begin a two-character escape, so a quote preceded by a lone backslash does not close the literal.

#### Scenario: Unterminated string literal in a condition

- **WHEN** a template's `<% if (...) %>` condition holds a quoted literal with no closing quote, such as a quote followed by many backslashes
- **THEN** rendering fails as an unsupported condition within a bounded time, well under a second, before any bytes are written to the target terminal

#### Scenario: Backslash before the closing quote

- **WHEN** a condition literal's final quote is preceded by a single backslash, as in `'a\'`
- **THEN** the literal is unterminated and rendering fails as an unsupported condition

#### Scenario: Unclosed tag or placeholder

- **WHEN** a template of up to the string limit holds `<%` with no closing `%>`, or `{` with no closing `}`, followed by long runs of whitespace
- **THEN** rendering and placeholder detection finish within a bounded time, well under a second
