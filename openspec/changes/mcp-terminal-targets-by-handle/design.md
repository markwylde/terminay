## Context

`resolveMcpTerminal` in `apps/terminay-server/src/mcp/host.ts` matches a reference against session ids
and displayed titles. The permission gate calls it to describe a request, and the
handler calls it again after the user allows it.

## Goals / Non-Goals

**Goals:** an approved request acts on the terminal the prompt named, or fails.

**Non-Goals:** changing handle format, tab ids in layout tools, or what a
terminal restarted under the same session id means for a pending approval.

## Decisions

**Handles only.** `resolveMcpTerminal` looks up the session id and nothing else.
This is the boundary crossed: terminal-session identity, which titles never
define. It matches "Terminal names over MCP" and the other terminal adapter,
which already resolves handles only.

With a handle as the reference, the retained request already names one terminal.
Describing and executing look up the same identity, and execution revalidates
that it exists and is in reach, so no separate pre-prompt rewrite of the
parameters is needed. The request the approval retains stays unaltered.

Alternative: keep titles and rewrite the parameter to a handle before the
prompt. Rejected: it keeps behaviour the spec forbids, and program-chosen titles
would still pick which terminal the prompt is about.

## Risks / Trade-offs

A caller that passed titles now gets `terminal_not_found` → it lists terminals
and passes the handle. The `terminal` parameter descriptions say it is a handle.

The prompt still names the terminal by its title, which a program can set, so a
title can mislead the reader but no longer changes where the request acts.
Left as is: the prompt wording is specified by `mcp-permissions`.

Server and stdio adapter ship together, so removing an error code needs no
compatibility handling.
