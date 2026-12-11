## Context

The MCP permission gate (ADR-0072, which carries forward the server-owned
approvals of ADR-0031) parks an Ask Permission request as a pending approval
whose summary and details come from `describeMcpOperation` in
`apps/terminay-server/src/mcp/host.ts`. The prompt is the only thing the user
sees before allowing a call, so it is the user-facing half of the permission
boundary: what it omits, the user cannot consent to. The details start
collapsed behind "Show details", so the summary is often all that is read.

In `dispatcher.ts` the gate runs on the raw, frozen request; each operation's
parser (`parseWriteTerminal`, `parseOpenTerminal`) runs only in its handler,
after approval. For `write_terminal`, the handler writes the text, then each
named key (`TERMINAL_KEYS`), then the submit key. For `open_terminal`, the
dispatcher may first anchor a split beside a tab (`anchorFor`), which can set
the project to that tab's, then `resolveOpenTerminalProject` picks the project
and the host starts the requested shell profile. Today the description lists
only text and Submit, or name and working directory.

## Goals / Non-Goals

**Goals:**

- The `write_terminal` prompt states every key the call presses, in order, in
  both the summary and the details.
- The `open_terminal` prompt states the shell profile, the project and, for a
  split, the placement the call would use, including defaults.
- Neither prompt is raised for a request that would be refused as malformed.

**Non-Goals:**

- Changing which keys exist, how input is written, or the permission groups.
- Validating every operation before its gate; other operations keep their
  current order.
- Showing `focus`: it only brings the new tab to the front on the agent's
  client and grants nothing.

## Decisions

- **Parse before asking, for these two operations.** The dispatcher hands the
  gate a `validate` callback running `parseWriteTerminal`/`parseOpenTerminal`;
  the gate calls it only when the policy is Ask, just before describing, and
  returns its `bad_request` without asking. Never Allow still refuses with
  `permission_denied` first, and Always Allow leaves the handler's own parse to
  refuse, so the spec's policy ordering is unchanged. The handler still parses again, so its
  behaviour is unchanged. Alternative: validate inside the describer — rejected
  because the parsers and the configured text limit live in the dispatcher and
  would be duplicated. Alternative: parse every operation before the gate —
  broader than this fix, and out of scope. Boundary: this sits on the
  server-side permission boundary (ADR-0072); the client cannot affect it.
- **Keys are always shown.** A **Keys** row lists key names joined by `, `, or
  `None`. A missing row would look like the misleading prompt this fixes.
  Alternative: show it only when keys are present — rejected for that reason.
- **Order follows the write.** Text, Keys, Submit. Alternative: Submit before
  Keys, grouping the booleans — rejected; the prompt should read as what
  happens.
- **The summary names keys and submit.** "type into T", "type into T, then
  press Enter", "press Ctrl+C in T" (no text), with "and submit it" or
  "then submit" appended when submitting. Alternative: a generic "type and
  press keys" — rejected; the point is to name a destructive key without
  opening the details.
- **Control characters in text are named, not refused.** `write_terminal`
  writes text exactly, and the mcp-server spec relies on that, so a carriage
  return in the text runs a command just as the Enter key would. Rather than
  change that contract, the summary says "with line breaks that press Enter"
  (or "with control characters that press keys"), and the Text row shows each
  control character other than line feed and tab as its Unicode control
  picture (`␍`, `␃`, ...). Alternative: reject control characters in text —
  rejected here because it changes what agents may send; it can be its own
  change.
- **Shell profile by name.** The describer reads the shell-profile catalogue
  (as `templateName` does for templates) and shows `Name (id)`, falling back to
  the id if the catalogue cannot be read or lacks it; an omitted profile shows
  `Default`. Alternative: the raw id — rejected because ids are opaque.
- **Project as the server would resolve it.** The describer mirrors the
  dispatcher and `resolveOpenTerminalProject` without mutating anything:
  1. a named project → its name, resolved through the host's handle codec;
  2. otherwise, with project reach → the caller's project (a split stays
     there too);
  3. otherwise, for a split beside a tab → that tab's project; for a split with
     no tab from a terminal caller → the caller's project; for a split from a
     chat or bot → "The project your window shows, or Automations if none",
     since only the client knows which it is and the dispatcher falls back to
     the automation space when it shows none;
  4. otherwise → the automation space, by its name, falling back to
     `AUTOMATION_SPACE_NAME` when the space has not been created yet (a chat's
     first `open_terminal` creates it only after approval).
  Resolution failures the handler would raise (a handle outside reach, a
  server-known `beside` tab outside reach, checked first as the anchor checks
  it, the automation space's terminal cap) are raised by the
  describer too, so the gate refuses without asking. Boundary: names are only
  looked up within the caller's reach (ADR-0072), so a prompt never reveals a
  project the caller cannot address.
- **Split placement.** A split adds **Split** with the side and the tab:
  `right of api server`, or `right of the tab in front` for a chat or bot.

## Risks / Trade-offs

- [The describer's project rule drifts from the dispatcher's] → the server test
  covers each branch by sending real requests through the host, and the delta
  spec has a scenario for each.
- [Parsing twice] → negligible; the parsers are pure and bounded.
- [The anchor moves while the prompt waits] → the dispatcher resolves a
  split's anchor again when the allowed call runs, so if the beside tab moves
  project, or a chat's window shows another project, before the user answers,
  the terminal opens where the anchor is then. This predates the change (the
  prompt named no project before); binding the resolved project into the
  approved request is a follow-up.
- [A future key or open option is added without a prompt row] → the server test
  asserts the full detail list, and the spec now names these details.
