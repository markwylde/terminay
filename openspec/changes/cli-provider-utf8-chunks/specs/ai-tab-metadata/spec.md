## ADDED Requirements

### Requirement: Provider output decoding

Terminay Server SHALL decode a provider CLI's stdout and stderr as one UTF-8
stream across chunk boundaries. When a multibyte character is split between
two or more reads of a stream, the decoded output SHALL contain the character
rather than U+FFFD replacement characters.

#### Scenario: Multibyte character split across stdout chunks

- **WHEN** a provider CLI writes a multibyte UTF-8 character so that its bytes
  arrive in more than one stdout chunk
- **THEN** the decoded output contains the character and no replacement
  character is introduced for the split

#### Scenario: Multibyte character split across stderr chunks

- **WHEN** a provider CLI writes a multibyte UTF-8 character to stderr so that
  its bytes arrive in more than one chunk
- **THEN** the error text the server reports contains the character and no
  replacement character is introduced for the split

#### Scenario: Character split across three or more chunks

- **WHEN** the bytes of one multibyte UTF-8 character arrive in three or more
  chunks
- **THEN** the decoded output contains the character
