## Context

ADR-0221 made workflows records in one list, each with an owner, and chose to keep a terminal's workflows after the terminal closed so a message could still show them. In use they accumulate, up to 200, and only a bot's own page offers a delete. The MCP tools find a workflow only through a terminal the caller can address, so once the terminal is gone the workflow is out of reach.

## Goals / Non-Goals

**Goals:** a workflow never outlives its owner; every workflow can be deleted by the user and by an agent whose reach covers it; existing leftovers go.

**Non-Goals:** deleting several at once; undo; an agent creating a workflow for a bot or for a terminal that is not running; changing the automatic making way of finished workflows.

## Decisions

**A terminal is closed when it has left the workspace and is not running.** A shell can end while its tab stays open, when it exits or when a restart of the machine ends every shell. The tab is still there to be read, so its workflows are marked ended, as now, and are deleted when the tab closes. Deleting on every exit was rejected: a reboot would delete the workflows of every open tab.

**Two events, either order.** The workspace reports that the terminal's record was removed, and the terminal service reports the exit. The composition deletes on the first if the terminal is not running, and on the second if the workspace has no record of it. A workflow created between the two goes with the exit. The release of ended sessions is not used, since the service also releases sessions whose tab is open, to bound memory.

**Leftovers are found at start, not migrated once.** After sessions are reattached and stale terminals reaped, the store deletes the workflows of a terminal that is neither running nor in the workspace, and of a bot that does not exist. This also covers a crash between closing a terminal and deleting its files. A corrupt copy is set aside, never deleted, and one whose read fails is left alone (ADR-0173).

**A server without bots deletes no bot's workflow.** Some platforms run no bots, and there every bot would look deleted. A corrupt list of bots stops the start before this, unless the user chose to start fresh, and then those bots are gone.

**A failed delete means different things.** When a user or an agent asks for one, it is refused and the workflow stays. When the owner is gone there is nobody to refuse, so the record leaves the list, the rest go on, and the next start removes the file.

**By id, the caller's reach decides, not a terminal.** The boundary crossed is MCP reach (ADR-0072). With a workflow id and no terminal, the tool reads the workflow, then checks its owner: with workspace reach any workflow; with project reach only one of a terminal in the caller's own project. Anything else fails with `no_workflow`, the answer for an id that does not exist, so nothing is disclosed. A bot's workflows are not in any project, so project reach never includes them. The project is the one the terminal is in now, not the one last stored. The approval prompt is written from the same check, before the user is asked, so it cannot name a workflow the caller does not reach. The client protocol gets the same by-id commands under each client's own boundary. Permission groups do not change: reading is Read terminals, and changing and deleting are Full terminal management.

**Naming a terminal still means that terminal.** An id that is not one of the named terminal's open workflows fails, as now.

**Listing everything is asked for.** A caller in a terminal that gives no terminal still gets its own workflows, since agents rely on it. `all: true` lists every workflow in reach. A chat or a bot has no terminal, so for it leaving out the terminal means the same. The list comes in pages of up to 50 with an offset, cut shorter by size, since 50 long workflows would pass the response limit.

**An ended workflow says "Ended" and opens its tab if there is one.** "Terminal closed" is no longer true of any workflow. Finished workflows that made way on a running terminal are ended too, and the word fits both.

**An ended workflow can be changed.** The rule that it could not protected a record of what had been. A bot that is asked to correct or tidy one needs it, and nothing depends on it being fixed.

**The page's delete is in each workflow's More menu.** Stack, List and Columns each have a More button with Delete…, and the narrow workflow page has it too. The question names the workflow and says whether an agent is still using it. In Columns the button is on the line above the heading, because the heading has the header's full width (#839).

## Risks / Trade-offs

- [A message that shows a closed terminal's workflow no longer can] → it says the workflow is not available, as for any deleted one.
- [Deletion cannot be undone] → the user is asked first; an agent's call follows its permission group.
- [Offsets shift when workflows are deleted between pages] → the tool's text says to list again after deleting.

## Migration Plan

The first start deletes ownerless workflows. Rolling back does not bring them back; an older server otherwise reads the same files.
