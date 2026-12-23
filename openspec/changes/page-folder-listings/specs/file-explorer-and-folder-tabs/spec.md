## ADDED Requirements

### Requirement: A directory listing shows every item up to its limit

The Explorer and Folder tabs SHALL show every listable item of a directory,
reading every page the server offers, up to 5,000 items. Ignored entries are
not listable. The Folder tab header SHALL count the files and folders shown.

#### Scenario: A directory longer than one page

- **WHEN** a directory holding 302 files is expanded in the Explorer or opened
  in a Folder tab
- **THEN** all 302 are shown and the Folder tab header reads "302 files · 0
  folders"
- **AND** no note is shown

#### Scenario: A directory of exactly the limit

- **WHEN** a directory holds exactly 5,000 items
- **THEN** all are shown and no note is shown

#### Scenario: A later page fails

- **WHEN** reading a page after the first fails
- **THEN** the listing fails as a whole and no partial directory replaces what
  was shown

#### Scenario: Opening a shell beside a large directory

- **WHEN** the client only asks whether a path is a directory
- **THEN** it reads a single page

### Requirement: A listing cut short at the limit says so

A directory holding more than 5,000 items SHALL show the first 5,000 in listing
order with a note of how many are shown and how many the directory holds: after
the items in the Explorer and under a tree's subfolder, and above the items for
a Folder tab's own directory. When it is the Folder tab's own directory, the header SHALL give the
directory's total items. Where the server reports no total, the note and header
SHALL NOT state one.

#### Scenario: A directory past the limit

- **WHEN** a directory holding 5,002 items is expanded in the Explorer or opened
  in a Folder tab
- **THEN** 5,000 are shown, with "Showing the first 5,000 of 5,002 items."
- **AND** the Folder tab header reads "5,002 items"

#### Scenario: A subfolder of a Folder tab past the limit

- **WHEN** a subfolder past the limit is expanded in a Folder tab's tree
- **THEN** the note follows that subfolder's items
- **AND** the header still describes the tab's own directory

#### Scenario: A server that reports no total

- **WHEN** a listing is cut short and its page carries no total
- **THEN** the note reads "Showing the first 5,000 items." and the header reads
  "5,000+ items"
