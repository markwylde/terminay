## ADDED Requirements

### Requirement: A terminal reports its path quoting

Terminay Server SHALL determine each terminal's path quoting from the shell it runs: `powershell` for `pwsh` or `powershell`, `cmd` for `cmd`, `fish` for `fish`, and `posix` for every other shell. For a WSL terminal it SHALL use the shell run inside WSL, and `posix` when none is named. The server SHALL report the quoting to every client that attaches to the terminal, including after the session survives a server restart. It SHALL NOT be derived from the client's platform.

#### Scenario: cmd.exe terminal

- **WHEN** a client attaches to a terminal whose server launched `C:\Windows\System32\CMD.EXE`
- **THEN** the server reports `cmd` quoting

#### Scenario: PowerShell terminal

- **WHEN** a client attaches to a terminal whose server launched `pwsh` or `powershell.exe`
- **THEN** the server reports `powershell` quoting

#### Scenario: WSL terminal

- **WHEN** a client attaches to a terminal launched from a WSL profile that names no shell
- **THEN** the server reports `posix` quoting

#### Scenario: Terminal kept across a restart

- **WHEN** a terminal running `cmd.exe` is kept by a session holder across a server restart and a client attaches to it afterwards
- **THEN** the server reports `cmd` quoting

### Requirement: Inserted paths are quoted for the terminal's shell

Every file path Terminay inserts into a terminal, by paste, drop, file-tree drag or clipboard image, SHALL be quoted for the terminal's reported quoting so its shell reads one argument naming that path: `posix` and `fish` in single quotes escaped by that shell's rules, `powershell` in single quotes with PowerShell's quote characters doubled, `cmd` in double quotes. No reported quoting, or one the client does not know, SHALL mean `posix`.

#### Scenario: Pasting a path with spaces into cmd.exe

- **WHEN** a Desktop user pastes a copied file `C:\Users\Sam Lee\notes.txt` into a terminal with `cmd` quoting on the Local server
- **THEN** `"C:\Users\Sam Lee\notes.txt"` is inserted
- **AND** a program started from that line receives the path as one argument

#### Scenario: A folder path ending in a backslash in cmd.exe

- **WHEN** the path `C:\Users\Sam Lee\` is inserted into a terminal with `cmd` quoting
- **THEN** the trailing backslash is doubled before the closing quote, so a program receives `C:\Users\Sam Lee\` as one argument

#### Scenario: Text that would break out of cmd.exe quoting

- **WHEN** text containing a backslash and a double quote, such as `a\b" & calc & "`, is dropped onto a terminal with `cmd` quoting
- **THEN** the inserted text contains no double quote other than the opening and closing ones, and no line break
- **AND** nothing after it runs as a separate command

#### Scenario: Dropping a path with an apostrophe into PowerShell

- **WHEN** a file `C:\Users\Sam O'Brien\notes.txt` is dropped onto a terminal with `powershell` quoting
- **THEN** `'C:\Users\Sam O''Brien\notes.txt'` is inserted

#### Scenario: Curly apostrophe in a PowerShell path

- **WHEN** a path containing `’` is inserted into a terminal with `powershell` quoting
- **THEN** that character is written twice inside the single-quoted path

#### Scenario: fish and a trailing backslash

- **WHEN** the path `/tmp/odd\` is inserted into a terminal with `fish` quoting
- **THEN** `'/tmp/odd\\'` is inserted

#### Scenario: POSIX shell

- **WHEN** a path `/home/sam/Bob's file.txt` is inserted into a terminal with `posix` quoting
- **THEN** `'/home/sam/Bob'\''s file.txt'` is inserted

#### Scenario: Several paths at once

- **WHEN** two copied files are pasted into a terminal with `cmd` quoting
- **THEN** each path is double-quoted and the two are separated by one space

#### Scenario: Clipboard image into PowerShell

- **WHEN** an image-only clipboard is pasted into a terminal with `powershell` quoting
- **THEN** the path of the PNG written for it is inserted with PowerShell quoting

#### Scenario: Quoting follows the terminal's server, not the client

- **WHEN** a macOS Desktop user drops a file onto a remote terminal whose server reports `powershell` quoting, or a Windows Desktop user drops one onto a remote terminal whose server reports `posix` quoting
- **THEN** the uploaded server path is inserted with the quoting the server reported

#### Scenario: No reported quoting

- **WHEN** a path is inserted into a terminal whose server reports no quoting, or a quoting the client does not recognise
- **THEN** it is quoted with POSIX single quotes
