## Why

Pull requests go red on the "Real MCP CLI compatibility" job even though every
compatibility assertion passed, so authors re-run CI for a failure their change
did not cause (#953, seen on PR #952). The job's final cleanup removes the work
directory while an orphaned `agy` child is still writing under
`agy-probe-home/.gemini/antigravity-cli`, and `rm` rejects with `ENOTEMPTY`.

## What Changes

- The compatibility test's cleanup first ends any process still running or
  holding files inside its work directory (agy's leftover children), then
  removes the directory with bounded retries.
- If processes cannot be inspected or the directory still cannot be removed,
  cleanup prints a warning and the run's result is decided by its assertions
  alone. The container is discarded (`docker run --rm`), so nothing leaks.
- Every client the test runs gets a working directory inside the work
  directory (not its home), so leftovers are traceable to it. Processes
  cleanup ends are listed in a warning.
- Cleanup moves into a small module, `scripts/mcp-cli-real-cleanup.mjs`, copied
  into the compatibility image and covered by a `node --test` suite that runs a
  late writer in the probe home. That suite and the existing container contract
  test run on every pull request through `npm run smoke`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mcp-server`: adds the requirement that the isolated provider compatibility
  test's result comes from its assertions, not from removing its scratch
  directory.

## Impact

- `scripts/mcp-cli-real-compat.test.mjs`, new `scripts/mcp-cli-real-cleanup.mjs`
  and `scripts/mcp-cli-real-cleanup.test.mjs`,
  `scripts/mcp-cli-real-container-contract.test.mjs`.
- `Dockerfile.mcp-cli-compat` (copies the cleanup module).
- `package.json` `smoke` and `test:mcp-install` scripts.
- No product code, no protocol, no UI.
