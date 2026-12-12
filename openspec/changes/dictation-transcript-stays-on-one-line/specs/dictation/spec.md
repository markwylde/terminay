## ADDED Requirements

### Requirement: Transcript is inserted as one line

The server SHALL insert a transcript as a single line. Each line break or tab, with the spaces and breaks around it, SHALL become one space, and leading and trailing whitespace SHALL be removed. Line breaks are carriage return, line feed, vertical tab, form feed, next line, and the Unicode line and paragraph separators. A provider code fence or label SHALL be removed even after a leading line break. The returned transcript SHALL be the same line, without an appended newline.

#### Scenario: Provider returns line breaks

- **WHEN** the provider returns `echo one`, a line break, `rm -rf build`, a line break and a tab, and `and then`, and append-newline is disabled
- **THEN** the terminal receives exactly `echo one rm -rf build and then`, with no carriage return, line feed, or tab
- **AND** the returned transcript is `echo one rm -rf build and then`

#### Scenario: Line breaks with append-newline enabled

- **WHEN** the provider returns a line break, `first`, a carriage return, `second`, and a line break, and append-newline is enabled
- **THEN** the terminal receives `first second` followed by one newline
- **AND** the returned transcript is `first second`

#### Scenario: Leading and trailing breaks with append-newline disabled

- **WHEN** the provider returns a tab and a line break, `hello`, and a carriage return and line feed, and append-newline is disabled
- **THEN** the terminal receives exactly `hello`

#### Scenario: Tabs and spaces around a break

- **WHEN** the provider returns `foo`, a tab, `bar`, two spaces, a line break, two spaces, and `baz`
- **THEN** the terminal receives `foo bar baz`

#### Scenario: Only line breaks and tabs

- **WHEN** the provider returns only carriage returns, line feeds, tabs, and spaces
- **THEN** the request fails as an empty transcript and nothing is written, whether or not append-newline is enabled

#### Scenario: Fenced reply starting with a line break

- **WHEN** the provider returns a line break, a `text` code fence, `echo one`, a line break, `echo two`, and a closing fence
- **THEN** the terminal receives exactly `echo one echo two`

#### Scenario: Plain spaces are kept

- **WHEN** the provider returns words separated by two spaces and no line break or tab
- **THEN** the terminal receives the words with both spaces kept
