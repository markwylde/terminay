## Context

An extension process can host language server children for several projects.
Each child and its stdio belong to its project session. Within the extension
supervisor's process boundary, an asynchronous stdin error can escape the
session because the runtime catches only exceptions thrown by the write call.

## Goals

Keep stdin errors local to the child stream and preserve one exit report per
session with the child process outcome.

## Decisions

Register a persistent stdin error listener immediately after spawning the
language server and before the first protocol write, so it covers initialization
through shutdown and handles late errors after exit. Use the existing child
exit and process error handlers to settle pending requests and report the
outcomes used for crash accounting. Tearing down on the stream event could
report a failure before the child supplies its exit code or signal. If the
child remains alive after a stream error, outstanding requests stay bounded by
the existing deadlines.

Use the runtime's injected spawn function with in-memory stream doubles.
Simulate stdin errors before and after exit, verify that an outstanding request
rejects when the child exits, and complete a request against a sibling session
in the same runtime.

## Risks / Trade-offs

This listener contains errors across the extension process to language server
child boundary. The existing child lifecycle supplies diagnostic and accounting
information from the process exit.
