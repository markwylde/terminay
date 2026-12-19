## Context

ADR-0097 binds a workflow to one terminal session, one each. The store is a map from session id to workflow with a file per session, deleted when the session ends. Every operation, event, MCP tool and screen addresses a workflow through its terminal. ADR-0128 gave steps dependencies; ADR-0220 gave bot messages a widget drawn from known parts.

## Goals / Non-Goals

**Goals:** one list of workflows with owners; several per terminal or bot; a workflow shown live in a message; a terminal with one workflow looks and behaves as it does now.

**Non-Goals:** Terminay running steps (ADR-0097 stands); moving a workflow between owners; workflows spanning servers; a user editing steps by hand; workflows owned by a chat.

## Decisions

**The owner is part of a workflow's address, and its id is its identity.** An owner is `{terminal, sessionId}` or `{bot, botId}`. Tools take an optional `workflow_id`. Without one, a step update finds the workflow by its step id, which is already unique, and a read uses the only open workflow. With several open and no id, a read is refused and lists them. So today's agents, which never pass an id, keep working.

**One file per workflow, in a directory per owner.** When both copies of a file are unreadable, the owner must still be known, so it is in the path and not only in the file. It is `workflows/owners/<owner>/<workflow>.json`: a server from before this change ignores that subdirectory. Records are read from the old directory once, rewritten, then removed there.

**Ending is a mark, not a delete.** When a session ends its workflows get an end time. They leave the terminal's surfaces at once and Home after a day, and can still be read by id, which is what a message needs. A copy of the last state inside the message was rejected: it would go stale while the workflow runs.

**Finished workflows make way.** Creating a workflow on a terminal whose workflows are all finished ends those. That is what happens today with one, and it stops a long-lived terminal from collecting old ones. While any is unfinished, the finished ones stay listed, so a batch of ten keeps showing ten.

**Bounds.** At most 50 open workflows per owner. Ended workflows are kept to the latest 200 on the server, and a bot's finished ones to its latest 200. Beyond that the oldest go. Without a bound they would grow for ever in memory and on disk.

**Bots get runtime tools, not only Terminay control.** The boundary crossed here is a bot's authority. Terminay control is a permission the user grants a bot; keeping a checklist of its own work is not. So the bot's own runtime tools manage only the bot's own workflows, always, and bound to its live execution. Its Terminay tools still reach terminals' workflows when the user allows that.

**A message names a workflow; the reader's client resolves it.** The tag carries only an id. The client asks the server for it under the reader's own authority, so a message cannot show a workflow its reader may not see. The tag is found by Terminay before Markdown is drawn, outside code, and is replaced by a component; message HTML stays escaped.

**Clients ask for every owner.** `workflows.list` without `owners` keeps answering one view per running terminal, so an older client never receives a record it cannot read. Views for bots and ended workflows leave out prompts, which keeps the list small.

**One dial for several.** A terminal's tab shows the steps of all its listed workflows together. Any step needing the user turns it red.

**The pull request is named, its facts are not.** A bot has no folder to derive one from. The workflow stores a URL; the chip's checks are shown only where this server already publishes facts for that pull request. Terminay contacts no forge for it.

## Risks / Trade-offs

- [An agent creates duplicates where it was refused before] → results and tool text say how many are open, and `replace_workflow_id` still replaces.
- [Two unfinished workflows make "the workflow" ambiguous in launch text] → the launch and resume text names the id when a terminal has more than one open.
- [Home fills up] → finished and ended workflows leave after a day.
- [A crash between writing a replacement and removing the old one leaves both] → nothing is lost, and the extra one can be removed.

## Migration Plan

On start the server moves each file of a running session into the new layout and marks the rest ended. Rolling back shows no workflows from after the upgrade; the older server ignores the new directory.
