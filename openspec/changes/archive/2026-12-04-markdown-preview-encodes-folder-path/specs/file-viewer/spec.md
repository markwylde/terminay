## ADDED Requirements

### Requirement: Markdown preview folder paths are URL data

When a Markdown preview resolves a relative link or asset against the file's folder, the folder path SHALL be encoded as URL data. No character in a folder name SHALL add markup or attributes to the preview or change which file a link or asset resolves to.

#### Scenario: Folder name with HTML characters

- **WHEN** a Markdown file in a folder whose name contains quotes, `<`, `>` or `&` links a relative image or file
- **THEN** the preview contains only the image or link element Markdown produced, with no attribute or element taken from the folder name
- **AND** the image or link resolves to the file inside that folder

#### Scenario: Folder name with URL characters

- **WHEN** a Markdown file in a folder whose name contains `#`, `?`, `%` or a space links a relative file
- **THEN** following the link opens the file inside that folder

#### Scenario: Windows drive folder

- **WHEN** a Markdown file in a folder such as `C:\Users\me\project`, or at a drive root such as `C:\`, links a relative image or file
- **THEN** the image or link resolves to the file inside that folder

#### Scenario: Windows network share folder

- **WHEN** a Markdown file in a folder such as `\\server\share\dir` links a relative image or file
- **THEN** the image or link resolves to the file inside that folder on that share

#### Scenario: Folder name that is not well-formed Unicode

- **WHEN** a Markdown file is in a folder whose name contains an unpaired UTF-16 surrogate
- **THEN** the preview still renders, with no attribute or element taken from the folder name

#### Scenario: Backslash in a folder name

- **WHEN** a Markdown file on a POSIX path, in a folder whose name contains `\`, links a relative file
- **THEN** following the link opens the file inside that folder, with the `\` kept as part of the folder name

#### Scenario: Relative link already encoded in Markdown

- **WHEN** a Markdown file links a relative path that is already percent-encoded, such as `my%20notes.md`
- **THEN** the link opens `my notes.md` in the file's folder

#### Scenario: Relative link with an ampersand

- **WHEN** a Markdown file links a relative path containing `&`, such as `a&b.md`
- **THEN** the link opens `a&b.md` in the file's folder
