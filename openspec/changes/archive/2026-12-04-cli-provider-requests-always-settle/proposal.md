## Why

When a title or note request to Codex or Claude Code times out or is cancelled, the user can be left waiting on it forever: the request never reports the timeout, never frees its slot, and the Command Bar never leaves its working state. It happens whenever the provider CLI has started a helper process (#744).

The server kills only the CLI it started, then waits for that CLI's `close` event before it settles the request. `close` waits for every holder of the CLI's stdout and stderr pipes to let go, and a helper that inherited them outlives the kill. So the request is terminated but never settled.

## What Changes

- A provider CLI request settles once the CLI process itself has exited, whether or not something else still holds its output pipes. After the CLI exits, the server waits a short grace period for the pipes to drain, then stops reading them and settles with what it has.
- When a request settles, the server releases the CLI's stdio streams, so a helper left behind holds nothing that keeps the request, its timer or the server's handles alive.
- The existing outcomes keep their meaning: a timeout still reports `provider_timeout`, cancellation `provider_cancelled`, an oversized result `provider_output_too_large`, and a successful exit the output read before settling.
- Once the CLI has exited, a timeout or cancellation arriving during the drain grace no longer rewrites the outcome.
- Regression tests run a CLI whose helper holds the pipes and prove the request settles promptly after a timeout, a cancellation, oversized output, a failed exit and a successful exit, and that the server lets go of the pipes.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ai-tab-metadata`: adds the requirement "Provider requests settle once the CLI has exited": a provider request always settles once its CLI has exited, including when a process the CLI started still holds its output pipes.

## Impact

- `packages/server-core/src/aiService/cliProvider.ts` (`runCli`): settle on the child's `exit` plus a bounded drain grace instead of on `close` alone; destroy the stdio streams on settle.
- `packages/server-core/test/provider-cli.test.mjs`: reproduction tests for timeout and cancellation with a pipe-holding helper.
- No protocol, client, settings or UI change. Model discovery uses the same `runCli` path and gains the same guarantee.
