## Context

`Workflow` (server-core) holds a name copied from its template, steps, and their status. `create_workflow` refuses a `name` beside `template_id`. Home's rows are built by `workflowsHomeModel.ts` and drawn by `WorkflowsHome.tsx` (wide) and `WorkflowsCompactPage.tsx` (phone); both lead with `row.name`. A bot's real session showed the gap: it opened terminals named `issue-35` and `issue-42`, called `create_workflow` with only a `template_id`, then typed `claude` and its own prompt, so the launch instruction was never read.

In-force ADRs that bear on this: 0097 (agents drive and report; Terminay never runs a step), as amended by 0128 (step dependencies), 0088 (durable canonical state), 0058 (live terminal titles).

## Goals / Non-Goals

**Goals:** tell workflows apart at a glance; give agents one obvious way to title one; ask agents that never saw the launch text; make untitled workflows readable now.

**Non-Goals:** titles on templates; a user-facing title editor; renaming the terminal or linked folders; generating titles in Terminay; changing how workflows group.

## Decisions

1. **A separate `title`, not a renamed `name`.** `name` is the routine and is what grouping relies on. Letting an agent override `name` would lose the group and hide which template ran. Empty means none.

2. **Additive record field, same schema version.** A record without `title` reads as `''`. A stored title that is not text makes the record corrupt, so ADR-0088's recovery from the previous copy applies to it as to any other field. An older server drops the field on its next write, losing only the title.

3. **The title is outside the serialized size bound.** Counting it would let setting a title fail on a workflow at the bound. At 120 characters it encodes to at most 720 bytes, inside the 8 KiB the bound leaves for the envelope. A test drives a maximal workflow with a maximal title through stdio.

4. **`set_workflow_title` and a `workflow.set-title` command, beside the step update.** The command takes the same exact target (server, project, session) and is authorised against the caller's boundary, so it crosses no new boundary: an MCP caller's terminal is resolved within its reach first, and a terminal outside it fails as one that does not exist. It is in Full Terminal Management, as `update_workflow_step` is. Reusing `update_workflow_step` with an optional title was rejected: it needs a step id and hides the capability. `workflow_id` is required, so a call planned against a workflow that has since been replaced is refused, as a step id does for a step. Every result that asks for a title carries the id.

5. **The hint lives in tool results.** Descriptions and launch text do not reach a bot's child agent or a workflow already running; every result does. The hint is one fixed sentence built in the MCP adapter, so no stored or user text is put into an instruction, and it stops once titled or finished. Refusing untitled workflows was rejected: it would break existing callers.

6. **One label rule per place, as pure functions.** Home: title, else terminal title. The terminal's own surfaces: title, else name, because the terminal's name is already on the tab above. Both are small functions used by every surface, computed from the live row so the title stream (ADR-0058) still moves labels. Text equal to the label is not repeated.

7. **Titles are untrusted text.** Agents and bots write them from issue text. They are one control-free line, rendered as text nodes only, and decide nothing: titles never define authority.

## Risks / Trade-offs

- [The hint adds a sentence to results while untitled] → fixed, short, and gone after one call.
- [An untitled workflow's label is whatever its terminal is called, such as a shell name] → the name is under it, and agents are asked for a title.
- [Name, project, terminal, and age do not fit one phone line] → the name has its own line, the project and terminal each shorten on their own, and the age is always shown.
- [`fast-pwa-resume`, `server-notification-manager`, `bot-sessions-remember-rules`, and `phone-review-fixes` hold full copies of requirements this change also modifies, and `phone-review-fixes` adds compact-workspace requirements that name the workflow, and are awaiting archive] → this change's addition to each requirement is made in their deltas too, keeping what they add, so archiving in any order keeps both.

## Migration Plan

None. Records without a title read as untitled. Rolling back drops titles only.

## Open Questions

None. No in-force ADR needs revisiting.
