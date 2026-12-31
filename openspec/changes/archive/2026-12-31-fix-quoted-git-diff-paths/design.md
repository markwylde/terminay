## Context

The Git service parses a bounded patch into file and hunk records. The first literal space followed by `b/` is currently treated as the separator between the two file fields. Git may quote either field independently. Git status uses NUL-delimited paths and already supplies the decoded names.

## Decisions

- Find the header field boundary before decoding. A quoted source ends at its first unescaped double quote. Consume each backslash and the character it escapes together so an escaped backslash can precede the closing quote. With an unquoted source, handle a quoted destination separately. For ordinary unquoted edits, check the expected split between identical names so a directory such as `space b/` is retained.
- Reuse Git's existing C-style path decoder for individual header fields and the full values of the extended rename and copy headers. The latter supply authoritative names for moves or copies. Decode the header fields before stripping Git's synthetic prefixes. Extended headers already contain repository-relative names.
- Parse the existing patch instead of issuing a second Git command for path metadata. The patch and its structured fields then describe the same repository snapshot. The selected server's existing Git authorization and output bounds apply to both.
- Use a real Git repository to compare status, path-scoped diffs and a whole-worktree renaming diff. Cover the plain control, UTF-8, an embedded double quote, mixed quoting in both rename directions, both-quoted paths, copies, and quoted added or deleted paths. Use the whole-worktree diff to cover a POSIX filename ending in a backslash.

## Risks and rollout

Git uses byte escapes for UTF-8. Decoding them through the existing byte-oriented helper preserves multibyte filenames. The result uses the current response schema and can ship with the server update.
