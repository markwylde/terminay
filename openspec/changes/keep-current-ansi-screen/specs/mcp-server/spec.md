## MODIFIED Requirements

### Requirement: Truncation boundaries

Raw pagination SHALL select only complete emitted Base64 quanta and SHALL advance `next` by exactly the decoded raw bytes. Text and ANSI presentation reads SHALL omit whole oldest rows or a complete valid presentation fragment without splitting a UTF-8 character or terminal control sequence, and SHALL report `presentation_truncated: true`. ANSI reads SHALL omit oldest scrollback before dropping any active screen content. If the ANSI serialization cannot fit without scrollback, the read SHALL return plain display text from the newest occupied rows of the active screen, separated by CRLF and within the UTF-8 byte budget. The newest row SHALL contribute its longest complete UTF-8 suffix if it cannot fit whole. For ANSI reads, `dropped_bytes` SHALL report the reduction from the full retained ANSI serialization in UTF-8 bytes, and `dropped_rows` SHALL count wholly omitted normal scrollback rows and active screen rows, excluding unused trailing blank screen rows. Validation, authority, cancellation, and terminal-lifecycle failures SHALL remain errors. The no-size-failure rule SHALL apply only to a valid output payload.

#### Scenario: Presentation shortened to fit

- **WHEN** a text or ANSI read must shorten its result
- **THEN** it omits whole oldest rows or a complete valid fragment, never splits a UTF-8 character or control sequence, and reports `presentation_truncated: true`

#### Scenario: ANSI scrollback exceeds the budget

- **WHEN** the current ANSI screen fits the budget after omitting older scrollback
- **THEN** the result replays the current screen and includes any retained scrollback in its original order

#### Scenario: ANSI screen exceeds the budget

- **WHEN** the ANSI serialization still exceeds the budget with no scrollback
- **THEN** the result contains a replayable display text fragment from the newest active rows, or is empty if no complete character of the suffix fits

#### Scenario: Alternate screen fragment

- **WHEN** the active screen is the alternate buffer and the ANSI serialization cannot fit without scrollback
- **THEN** the fragment contains display text from the alternate buffer and omits the hidden normal buffer and terminal mode changes

#### Scenario: Authority failure on a read

- **WHEN** a read fails validation, authority, cancellation, or terminal lifecycle
- **THEN** it returns an error
