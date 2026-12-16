# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (with the owner's decisions from the exploration)
- Change: bot-mentions-hand-over

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - check-in timers stay owner-approved polls; hand-overs add no poll, they are driven by session state events.
- openspec/adr/0041-liveness-deadlines-count-only-time-the-measurer-was-running.md - machine and socket deadlines are kept outside the no-deadline rule.
- openspec/adr/0089-bots-run-agents-in-their-own-container-over-acp.md - each mentioned bot runs in its own container and sign-in.
- openspec/adr/0093 (bot scoping of runtime tools), as amended by 0100 and 0138 - the scoping this change opens for posting.
- openspec/adr/0100-a-bot-may-hold-workspace-mcp-reach-when-its-owner-opts-it-in.md - Terminay MCP callers stay refused for bot operations, so posting goes through runtime tools.
- openspec/adr/0127-a-bots-executions-share-its-shell-and-desktop.md - mention executions use only the guest's own shell and desktop.
- openspec/adr/0134 (Terminay actions in the message log) - the guest's own-log record and the unreachable notices are action entries.
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - partly superseded by 0177; its allowlist and redaction rules are reused for cross-bot reads.
- openspec/adr/0149-a-bot-session-waiting-on-background-work-is-asked-whether-it-is-done.md - superseded and widened by 0178.
- openspec/adr/0163 (whether an execution posted) - guest posts count as the poster's post.

## Repository-Level ADRs Created

- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - three-level Other bots setting, a user @mention as a one-thread one-execution grant, and bot posts that never start executions; supersedes ADR-0138 in part.
- openspec/adr/0178-waiting-on-an-agent-has-no-deadline-it-is-watched-by-reminders-and-steering.md - no deadline on any wait for an agent's work, including hand-overs; check-ins remind and can release; supersedes ADR-0149.

## Notes

- ADR-0138 and ADR-0149 are left unedited.
