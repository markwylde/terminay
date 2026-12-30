## Context

The production MCP host and the server terminal adapter both use the canonical terminal presentation. The host currently forwards the public response budget to the emulator read. The adapter uses a larger byte allowance for that read, which can still exclude retained rows.

## Decisions

- An internal presentation option permits an omitted byte limit only for explicit text reads. The public read dispatcher supplies a validated byte limit for every format. The server collects the rows after its existing session authorization and parser drain. The full text stays inside the server.
- The input is the active xterm buffer. The authority bounds its dimensions and scrollback (1,000 retained scrollback rows by default, plus the normal screen). The alternate screen has only its screen rows. Row indexes are relative to that captured buffer. Reading all its text sets `presentation_truncated` to false, including after normal scrollback eviction.
- Build the ordered search response with existing literal matching and limits. The production host budgets the JSON matches array and the secondary adapter budgets the serialized result. The response keeps its metadata with an empty matches array if no match can fit. Context is reduced before a match is omitted. The first match omitted by the byte limit or `max_matches` ends the ordered result and sets `matches_truncated`. The public byte and match-count validation still belongs to the dispatcher.
- Use the same internal snapshot request in both MCP implementations. A fixed larger input byte allowance could still omit retained rows, including visual rows whose text takes several bytes per cell.

## Risks and trade-offs

Search may scan more text than before. Its input is bounded by the emulator's existing buffer, and the returned context and match count are bounded by the search response limits.

Issue #1516 edits the ANSI branch in the same checkpoint reader and updates the Truncation boundaries requirement. This change edits the text read path and the Presentation search results requirement. Both changes use the same retained presentation authority and can land independently.
