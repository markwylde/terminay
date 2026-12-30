## Context

MCP requests a byte-bounded snapshot from the server-owned xterm emulator. SerializeAddon writes older scrollback before current screen state. Clipping its UTF-8 string can remove the screen and leave an incomplete control sequence.

## Decisions

- Preserve the existing serialization whenever it fits. Measure the screen-only serialization before probing smaller scrollback counts. When it fits, binary search takes at most logarithmically many further probes in the retained row count and keeps the longest fitting suffix it measured. Changes in inherited styles can affect candidate sizes, so the search guarantees a fitting candidate and may omit a few extra rows.
- If removing all scrollback still leaves an oversized serialization, emit plain display text from the visible buffer, omitting trailing blank rows and separating rows with CRLF. The fragment replays as display text in a fresh terminal. When the newest row alone is oversized, choose its longest complete UTF-8 suffix so its trailing prompt or output can survive. A suffix may be empty at a budget smaller than its final character.
- Use the same drained emulator snapshot for every candidate and for the response position and geometry. Measure dropped bytes relative to the complete retained ANSI serialization. A partial newest row counts as retained when it contributes text. The read remains observational under the terminal-session authority boundary.

## Risks and trade-offs

The fallback prioritizes recent display text when the budget cannot represent full terminal state. A complete serialization retains the addon's existing treatment of wrapped rows, cursor position, and alternate buffers.

Issue #1515 edits search requirements and their text data path independently. This change edits only the ANSI branch of the presentation read and the Truncation boundaries requirement.
