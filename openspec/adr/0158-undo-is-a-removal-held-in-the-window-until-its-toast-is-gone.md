# ADR-0158: Undo is a removal held in the window until its toast is gone

Status: accepted
Date: 2026-12-01
Supersedes: none

## Context

Rule 32 says: if the server can put a thing back, remove it at once and offer
Undo, instead of asking first. The server has no way to put anything back. Its
delete commands for automations, recordings, shell profiles and bot memories
are final: an automation's run history, a recording's cast file and a memory's
file are gone when the command returns, and a recreated thing gets a new
identity and loses what referred to the old one.

Three ways to offer Undo were possible:

- Delete on the server and recreate on Undo. The identity, the history and the
  references are lost, so what comes back is not what was removed.
- A trash on the server: a restore command and a retention sweep for each of
  four stores, and a protocol change in every client.
- Hold the removal in the window that asked for it, and tell the server only
  when the way back is gone.

## Decision

1. A removal that offers Undo is held in the renderer. The thing leaves its
   list at once. The delete command is sent when the Undo toast goes: its time
   runs out, it is closed, another toast takes its place, its page goes away or
   the window is hidden. Undo sends nothing and lets go of the hold.
2. The list that shows the thing hosts the toast, because the place the removal
   was asked from, such as a detail tab, usually closes with it. With no such
   list on screen there is no way back to offer, so the removal asks through
   the shared confirmation and is sent at once on yes.
3. The held command is sent without the revision the window read when the
   removal was asked for, or with the revision current when it is sent. A
   refusal puts the thing back in its list and says why above it.
4. This is renderer state only. Nothing about a held removal is stored, sent to
   the server or shared with another window. No protocol or server change.
5. Removals the server cannot be asked to defer, or whose effect is felt before
   the list would show it, keep asking: a bot and its container, a file on
   disk, a device's access, a saved secret, a reset.

## Consequences

- Undo is exact: the same thing, with its identity, history and references.
- For up to the life of the toast, other windows, other devices, MCP clients
  and the scheduler still see the thing. A held automation can still run.
- If the window is destroyed without `pagehide`, the removal was never sent
  and the thing is still there on the next start. The failure is safe: nothing
  is lost that the person did not see removed, and they can remove it again.
- A screen that is not a design-system `Page` has no toast, so it keeps
  asking. The phone's Automations and Recordings pages are such screens today.
- A new removal gets Undo by naming its list's scope and holding the command;
  it needs no server work.

## Open items

- A server-side trash would make Undo survive a closed window and show the
  removal to other devices at once. It is not planned.
