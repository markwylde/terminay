## 1. Per-trigger revision

- [x] 1.1 Add `revision` to `BotTrigger` in the protocol and to `storedTrigger` (absent reads as 0). Verify: a stored trigger without one loads, and an invalid one is refused, in `bot-triggers.test.mjs`.
- [x] 1.2 Make `BotStore.putTrigger` own the revision, add `expectedTriggerRevision` to `putTrigger` and `removeTrigger`, and add `touchTrigger`. Verify: tests that definition and blocker changes advance it, that an expected-revision write always does, and that `evaluatedThrough`, missed counts, notice state and firings do not.
- [x] 1.3 Thread the expectation through `prepare`, `save`, `enable` and `remove`, checking before pending work is cancelled or a source stopped. Verify: a test that a stale delete and a stale disable leave pending firings.
- [x] 1.4 Add the `admit` callback to `runNow`, `reset` and `retry`, called after their refusals and before any effect. Verify: tests that refused calls leave the revision, pending work and observation memory unchanged.

## 2. Trigger tools

- [x] 2.1 Check the trigger's revision in update, delete, enable, run, reset and retry; return it per trigger from list, get and writes; bind list cursors to the bot's own rows. Verify: the spec's read-fire-write, user-edit and repeated-write scenarios as tests, including an unchanged update and a repeated disable.
- [x] 2.2 Drop `revision` from `triggers_create` and refuse a duplicate name inside the synchronous save. Verify: sequential and concurrent repeated creates make one trigger; two different names make two; a renamed or deleted name is free; several same-named triggers give the lowest ID.
- [x] 2.3 Check the trigger's revision in `outcome_report`, again after its last await and before storing, and return it. Verify: `bot-outcome-report.test.mjs`, with a trigger changed during redaction, unrelated store changes, and a replay after the revision moved.
- [x] 2.4 Update the briefing and tool descriptions. Verify: a test that no runtime tool text says "server revision".
- [x] 2.5 Route `triggers_test`, `triggers_memory`, `triggers_reset` and `triggers_retry`, and record reset and retry. Verify: a test that every listed trigger tool returns a result or a refusal, that another bot's trigger stays not found, and that an oversized test result or memory page is cut and an aborted call stops its test.

## 3. Refusals and loading

- [x] 3.1 Add one argument-refusal helper and use it in `BotExecutionRuntime.call`, for drafts, and for conditions in create, update, preview and test. Verify: tests for each refusal scenario, every condition kind, bounds, and inspect permission order.
- [x] 3.2 Mark the ten everyday tools in `tools/list`. Verify: `bot-runtime-bridge.test.mjs` asserts exactly those carry the mark.
- [x] 3.3 Run the real Claude Code CLI against a stub MCP server with one marked and one unmarked tool. Verify: evidence in `openspec/adr/evidence/` records the CLI version and flags, and that the marked tool is called without ToolSearch while the unmarked one needs it.

## 4. Project handles

- [x] 4.1 Share one project refusal text across the MCP adapters and mention handle lifetime in the `list_projects` and `open_terminal` descriptions. Verify: `mcp-workspace-scope.test.mjs` checks the text for a handle from another codec and for an unknown one.

## 5. Checks

- [x] 5.1 Run the server-core bot suites and terminay-server MCP suites, type checks and Biome. Verify: all pass, or a failure is shown to exist on `main`.
- [x] 5.2 Run `openspec validate --all`. Verify: this change and the main specs pass, and no change fails that does not fail on `main`.
