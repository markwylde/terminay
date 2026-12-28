## ADDED Requirements

### Requirement: A file watch follows its path

A file source SHALL observe whatever is at its configured path, and at each path below it that it watches, at the time of a change. When a watched folder is moved or deleted and another takes its path, the source SHALL observe the folder now there and SHALL stop observing the one that left. The same SHALL hold for a watched file that is replaced, and for the folder directly above the watched path. Include and exclude patterns SHALL apply to the files that differ after a replacement, not to the name of the replaced folder.

#### Scenario: Watched folder swapped

- **WHEN** the watched folder `site` is renamed to `site.old`, `site.new` is renamed to `site`, and a file is then added to `site`
- **THEN** the source reports the added file

#### Scenario: Folder below the watched one swapped

- **WHEN** a recursive file source is watching and a folder inside the watched folder is replaced by another under the same name, and a file is then added to it
- **THEN** the source reports the added file

#### Scenario: Old folder let go

- **WHEN** a file changes in a folder that was moved out of the watched path
- **THEN** the source reports no change

#### Scenario: Parent folder swapped

- **WHEN** the folder directly above the watched folder is renamed away, another takes its name, and a file is then added to the watched folder
- **THEN** the source reports the added file

#### Scenario: Watched folder recreated

- **WHEN** the watched folder is deleted and created again, and a file is then added to it
- **THEN** the source reports the added file

#### Scenario: Watched file replaced

- **WHEN** another file is renamed over a watched file while a program still has the old one open, and the new file is then edited
- **THEN** the source reports the edit

#### Scenario: Swap under a pattern

- **WHEN** a source including only `*.txt` has its watched folder swapped for one with a different `*.txt` file
- **THEN** the source reports that file and no file the pattern leaves out
