## Context

`tomlEntry.ts` edits `config.toml` as lines so that the user's comments, order
and formatting survive. It recognised one spelling of one header.

## Goals / Non-Goals

Goals: never leave Codex or Grok unable to load their configuration. Non-goals:
editing inline or dotted-key entries, or reformatting the user's file.

## Decisions

- **Keep editing text; parse to decide.** A small scanner finds header lines
  outside multi-line strings and arrays, `smol-toml` reads each header's key
  path, and parses the whole result before it is written. Re-serialising the
  parsed document would drop the user's comments.
- **`smol-toml`**: maintained, dependency-free, TOML 1.1. Format-preserving
  editors are less established, and a hand-written validator would be a second
  parser to trust.
- **Canonical header in the compared block**, so a re-spelled header is not a
  changed entry.
- **Replace removes `[mcp_servers.terminay.env]`** when the new block sets
  `env`; other sub-tables, such as tool approvals, are the user's and are kept.
  A plain install reaches
  this only when there is no entry, where the sub-table is a leftover.
- **Entries written without a header** (inline or dotted keys) are not edited;
  status reports them unavailable.

- **A repeated entry table is repairable**, not unavailable: it is the damage
  #1455 caused, so status says changed and replace keeps one table.

## Boundaries

The configuration belongs to another program and may hold secrets; the refusal
message carries only the parser's first line, which a test checks for secrets.
Writes stay atomic. The MCP adapters gain one third-party library; they still
share no code with session detection.

## Risks

- An already invalid file can no longer be installed into → intended; the
  message says why.
