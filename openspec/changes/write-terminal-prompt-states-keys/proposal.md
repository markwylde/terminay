## Why

When Full Terminal Management is Ask Permission, the inline prompt for a
`write_terminal` call reads "wants to type into Terminal 1" and, in its
details, "Submit: No", but never mentions the named keys the call also
presses. A call such as `write_terminal {text: "rm -rf ~/x", keys: ["Enter"]}`
reads as typing without running, the user allows it, and the command runs
(#1017). The prompt for `open_terminal` likewise leaves out the shell profile it
starts and the project it opens in. The mcp-permissions spec already requires a
prompt to state the full details an operation would apply; these two prompts do
not, and they can be raised for requests that would be refused as malformed only
after the user allowed them.

## What Changes

- Text is written exactly, so a line break in it presses Enter. The prompt
  says so ("type into Terminal 1 with line breaks that press Enter") and shows
  each control character in the Text row visibly (`␍`).
- The `write_terminal` prompt's summary says what the call does beyond typing:
  "type into Terminal 1, then press Enter", "press Ctrl+C in Terminal 1",
  "type into Terminal 1 and submit it".
- Its details gain a **Keys** row listing every named key in order (for
  example `Enter` or `Ctrl+C, Ctrl+D`), or `None`, between **Text** and
  **Submit** — the order the input is written in.
- The `open_terminal` prompt always states the **Shell profile** (the profile's
  name and id, or `Default`) and the **Project** it opens in, by name, as the
  server would resolve it: the named project; for a split, the project of the
  tab it opens beside; otherwise the caller's project for project reach and the
  automation space for workspace reach (named even before the space exists). A
  split also shows **Split** with its side and the tab it opens beside.
- `write_terminal` and `open_terminal` requests are validated before any prompt
  is raised: a malformed request (unknown key, bad project handle, nothing to
  write, ...) is refused with `bad_request` when the policy would ask, and the
  user is never asked to allow a call that cannot run. Never Allow still
  answers `permission_denied`.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `mcp-permissions`: new requirements state that a
  terminal write names the keys it presses and whether it submits, in its
  summary and details, and that opening a terminal states its shell profile,
  project and placement; a malformed terminal write or open is refused before
  anyone is asked.

## Impact

- `apps/terminay-server/src/mcp/host.ts`: the approval descriptions for
  `write_terminal` and `open_terminal`.
- `apps/terminay-server/src/mcp/dispatcher.ts` and `permissionGate.ts`: parse
  those two operations before asking, only when the policy asks.
- New server test `apps/terminay-server/test/mcp-terminal-approval-details.test.mjs`,
  sending requests over the host's real control socket.
- E2E `e2e/mcp-approvals.spec.ts`: a keyed `write_terminal` and an
  `open_terminal` on Ask show their Keys, Shell profile and Project, with
  screenshots.
- No protocol, permission group, or policy change; what an allowed call writes
  or opens is unchanged.
