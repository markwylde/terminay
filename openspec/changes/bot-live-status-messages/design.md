## Context

A bot's messages live in one durable log per bot (ADR-0093). The store can already edit a message with a revision check, and clients already refresh on `message.edited`, but only the user can ask for an edit. Chat escapes all HTML in a bot's Markdown. The banner shows bot HTML in a sandboxed frame (ADR-0180), one per bot, and its one-line summary is parsed into plain parts and drawn by React.

Issue work runs across many short executions: each 15-minute trigger starts a fresh one. A live message must therefore be editable by any execution of the bot, not only the one that posted it.

## Goals / Non-Goals

**Goals:** one message per piece of work, current at a glance; the user is notified only by a post; nothing a bot writes can run in Chat.

**Non-Goals:** buttons or input in a widget (the banner's declared actions cover those); editing attachments; editing in another bot's channel; a fixed "task" data model; hiding the recorded action rows.

## Decisions

**A widget is a field beside the text, not markup inside it.** Notifications, search, excerpts, quotes and briefings keep working on plain text, and a client without widgets still shows a readable message. Allowing HTML inside Markdown would reopen `html: false` for every bot message and transcript.

**Parse to parts and draw with React; no frame.** This crosses the boundary between model-authored, untrusted content and the privileged workspace page. The widget is parsed in an inert document and walked into a closed set of parts, as the banner summary already is, so no bot markup reaches the DOM. A sandboxed frame per message was rejected: a long chat would hold dozens, each needing its height measured, for content that needs no script. A structured checklist JSON was rejected because models write small HTML well and a schema would need extending for every new shape.

**The server checks size and text, the client decides what is drawn.** The server has no HTML parser and gains none. Safety does not depend on it: every client draws only known parts. Size is measured as JSON because the widget travels in the 8 KiB detail response beside a slice of text.

**Revision check instead of an idempotency key.** Two runs may update one message, so the revision must be checked anyway. An edit that changes nothing succeeds, which makes a retry safe without spending one of the log's 20,000 stored keys on each progress tick.

**Edits keep the first revision and the latest seven.** Each edit appends a full row, and the log is capped at 16 MiB and rewritten on each save. Keeping the first row means a page begun earlier still finds the message, at worst with its first text.

**Quietness follows from sequence.** Unread counts and the acknowledged position use a post's sequence, which an edit keeps. The cost is that "needs you" written only in the widget alerts nobody, so the briefing pairs it with a thread reply.

## Risks / Trade-offs

- [A model keeps posting each step] → The briefing and both tool descriptions say the same thing, and the Terminay bot's skill, whose steps ask for a chat line, is changed too (below).
- [A live message goes stale when its trigger dies] → Check-ins and failure follow-ups still run and can edit it; the thread still carries any problem.
- [A question in a thread is missed, as #749 was for three days] → Thread replies notify, unread threads are pinned, and the live message says it needs the user.

## Migration Plan

Additive. Stored logs without widgets load unchanged. Rolling back leaves an unknown field that an older server keeps and its clients ignore.

The Terminay bot's skill lives in that bot's home, not in this repository. It is changed only after a server with `chat_edit` is running, because its steps name the tool:

- **Start (step 7):** post one top-level message per issue: `#N <title>` with a checklist widget (Reproduced, PR opened, CI green, Merged, Cleaned up; add Your review for a UI change). Save `message: <id>` in `active/N` and in the trigger's prompt. Never bundle two issues in one message.
- **Each check:** read the message with `chat_get`, then `chat_edit` it when a step changed. Link the PR in its item. Post nothing for started, green, merged, rebased or cleaned up.
- **Reply in the issue's thread only** for a question, a UI review with screenshots, a worry that stops a merge, or a failure the bot cannot fix. Also set the widget's status to "Needs you", and clear it once answered.
- **Finish:** tick the last item. Mention a leftover problem in the thread only if the user must act.
- This replaces "post one chat line" in the per-issue trigger prompt and "post the question TOP-LEVEL" for `asked_user:`. Re-asking once after 24 hours stays, in the thread.

## Open Questions

None.
