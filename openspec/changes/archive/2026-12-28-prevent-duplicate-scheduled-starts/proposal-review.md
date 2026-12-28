## Proposal review

agy / gemini-4-neon-high completed the required read-only review on 2026-12-28 (exit 0).

Accepted: correct superseded ADR references; document pending-start and active-count contracts; use real failed backend commits; cover independent manual reservations, trigger/MCP origins and shutdown release; explicitly rebuild before tests; include watchdog and specification-tool checks. Specs describe the user-visible skip reason; tests assert the exact previousRunStillRunning token. Machine-local reproduction commands are retained as evidence of the actual executed commands.

The existing run log can retain an in-memory running entry after a failed initial backend commit. This persistence limitation is documented in design.md; the issue's requested live-admission recovery is covered using the real backend. A persistence rewrite is outside this fix.

The suggested immediate spec sync/archive conflicts with the user's explicit instruction to use a separate archive PR after the bot reports merged. Delivery follow-up documents that sequencing.
