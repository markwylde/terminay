# ADR Review Manifest

## ADR Review Completed

- Date: 2026-11-28
- Reviewer: Claude
- Change: bot-sessions-remember-rules

## In-Force ADR Context Reviewed

- openspec/adr/0028-no-polling-without-owner-approval.md - the remember pass is started by a message event, and its 2-minute timer bounds an execution rather than polling.
- openspec/adr/0051-terminay-observes-agents-and-does-not-instrument-them.md, openspec/adr/0067-chat-providers-may-run-agents-as-an-owner-approved-exception.md - bots are the owner-approved exception. The extra remember execution is approved in this change and recorded in ADR-0152.
- openspec/adr/0088-terminay-state-files-are-replaced-durably-and-recovered-by-kind.md - the index is a bot-home file, appended to and never replaced. Session records keep their durable storage.
- openspec/adr/0091-bots-sign-in-with-their-own-credential.md - the pass uses the bot's own sign-in and lease.
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - fresh executions per message stay. Provider output stays diagnostic, and the server, not the pass, turns the answer into a line and an action entry.
- openspec/adr/0096-bots-use-terminay-owned-native-cli-drivers.md - launch flags (no tools, background model, `--bare` detection) live in Terminay's driver code. Extensions only declare data.
- openspec/adr/0127-a-bots-executions-share-its-shell-and-desktop.md - the pass holds no tools, so it never uses the shared shell or desktop.
- openspec/adr/0134-a-bots-terminay-actions-are-recorded-by-the-server-in-its-message-log.md - the Remembered entry reuses action entries. Decision 3 is superseded in part by ADR-0152.
- openspec/adr/0138-a-permitted-bot-reads-other-bots-through-allowlisted-runtime-tools.md - the pass gets no runtime tools, including no inspection tools.
- openspec/adr/0149-a-bot-session-waiting-on-background-work-is-asked-whether-it-is-done.md - its dedicated check-in slot is the model for the remember slot. Check-ins are not armed for remember executions.

## Repository-Level ADRs Created

- openspec/adr/0151-a-bots-memory-index-loads-through-the-agents-native-memory-location.md - every bot has an append-only `MEMORY.md` index. The agent's declared native memory directory is linked to `memories`, with a bounded context fallback when a launch does not load it.
- openspec/adr/0152-a-bots-standing-rules-are-recorded-by-a-separate-server-run-pass.md - a tool-less background execution per user message proposes one rule line. The server validates it, appends it and shows "Remembered: …". This supersedes ADR-0134 decision 3 for that entry only.

## Notes

Both ADRs were `proposed` during design and implementation, and were accepted when the deltas were synced into the main specs (task 7.5). ADR-0134 stays accepted and unchanged; its index row records that ADR-0152 supersedes it in part. The supporting measurements are in openspec/adr/evidence/bot-session-memory-and-rule-recording.md.
