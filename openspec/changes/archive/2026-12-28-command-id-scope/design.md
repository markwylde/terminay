## Context

The dispatcher checks request identity and contents within a live connection. The workflow template, automation, macro, and settings adapters also forward the client command ID into shared repository caches. Those caches can supply a previous outcome before evaluating the revision or the new mutation. Shell profile mutations share the settings cache through the catalogue. A profile create also derives its durable identity from the bare command ID.

## Goals / Non-Goals

**Goals**

- Keep application protocol replays within the live connection's bounded dispatcher ledger.
- Preserve the current revision check, persistence order, and change events for each accepted mutation.
- Keep existing direct repository callers' ability to provide an internal idempotency key.

**Non-Goals**

- Workflow template initial-load ordering is tracked in #1731.
- The general `workspace.command` store is governed by the workspace state's command-outcome requirements and ADR-0059.

## Decisions

- At the authenticated client to dispatcher boundary, the server owns the connection identity and verifies the wire command ID and request fingerprint. At each protocol adapter to canonical repository boundary, pass mutation contents and expected revisions. The shell profile adapter uses the catalogue, which writes through the settings repository. This gives protocol retries one retention window and preserves existing authorization and revision checks.
- At the shell profile create boundary, assign a server-generated `profile:<24 lowercase hex>` ID via 12 random bytes, overriding a supplied profile ID. A retained retry gets the original profile ID from the dispatcher. Existing persisted profile IDs remain stable.
- The server MCP host invokes settings, shell profile, workflow, and macro execution handlers directly with an internal principal and a fresh command ID per invocation. Those calls already represent independent operations. They continue to enforce their own permissions and expected revisions.
- A connection-scoped key in every repository could prevent cross-connection hits. Each cache could still outlive the dispatcher and retain an outcome that the dispatcher no longer recognizes. Using the dispatcher alone for protocol outcomes avoids that second lifetime.

## Risks / Trade-offs

- [A shared settings cache can replay an outcome across features] → Exercise collisions between settings and shell profile requests as well as within each adapter.
- [A new connection may reissue a previously committed create] → Treat it as a new request and apply current validation and revision checks. For example, a replayed profile name can fail duplicate-name validation.
- [Issue #1731 changes the template repository concurrently] → Keep this fix in the protocol adapter. Recheck origin/main before pushing and retain the independent initial-load fix when integrating.
