## 1. Reproduce

- [x] 1.1 Add failing approval tests in `mcp-terminal-approval-details.test.mjs`; verified by each failing on unchanged source.

## 2. Fix

- [x] 2.1 Shell profile values and startup mode; verified by its test passing.
- [x] 2.2 Workflow and template prompts; verified by the workflow test passing.
- [x] 2.3 Name tabs, folders and workspace windows; verified by their tests passing.
- [x] 2.4 Refuse a template copy whose template changed while pending; verified by its test.

## 3. Verify

- [x] 3.1 Sync the delta into `openspec/specs/mcp-permissions/spec.md`; verified by `spec-coverage`.
- [x] 3.2 Build, server MCP tests, lint, `spec-coverage` and `openspec validate --all` pass.
