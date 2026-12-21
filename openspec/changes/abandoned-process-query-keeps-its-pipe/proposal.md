## Why

Terminay Desktop can die in the middle of a foreground check. The main process ended with `ERR_OUT_OF_RANGE … Received 1817` from `Pipe.onStreamRead` while an end-to-end test polled a busy terminal (issue #1438).

The pipe is the standard output of the `ps` that reads the process table. A fresh foreground observation abandons the one in flight, and abandoning it destroys that pipe at once. When an attached inspector runs that request just as Node delivers a read on the same pipe, Node takes the byte count for an error code and throws, and nothing catches it.

## What Changes

- An abandoned foreground, working-directory, process-table or host-statistics query releases its caller at once and asks its process to stop. It no longer destroys the pipe the process writes to; the pipe closes when the process ends.
- Every such query in Desktop, the standalone server and server-core runs through one shared function.
- A regression test runs the real foreground observer under an inspector and lands requests inside the pipe's read.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `terminal-workspace`: adds a requirement for what happens to a host query that is abandoned while its output is arriving.

## Impact

- `electron/processCwd.ts`, `apps/terminay-server/src/processCwd.ts`, `packages/server-core/src/hostStats/reader.ts`, `packages/server-core/src/serverPerformance/terminalResources.ts`, and a new exported function in `packages/server-core/src/processObservation/`.
- `package.json`: the new test joins `test:close-protection`.
- No protocol, setting, dependency or visible change.
- Fatal error handling stays as it is: an unexpected exception still ends Desktop and is recorded.
