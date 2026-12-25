# Design

## Context

node-pty on Windows throws for any signal, and queues every call made before
the terminal's first output, running it from a socket callback where nothing
catches a throw. Closing a console twice is not safe.

## Goals / Non-Goals

Goal: the holder ends Windows processes as the in-process adapter does.
Not a goal: ending a terminal that never prints before the holder exits, or
changing POSIX signalling.

## Decisions

- **One helper, `createPtyKill(platform)`** in `terminalService/ptyKill.ts`. On
  POSIX it forwards the signal. On Windows it calls `kill()` with no argument,
  once per process, and reports a closed console so both paths stop sending it
  input and resizes, which node-pty could run against a released handle. Both `createNodePtyFactory` and `SessionHolder` use it, so
  the two paths cannot drift again. Catching errors around the holder's calls is
  not enough: the queued throw happens outside any caller's `try`.
- **The holder takes an optional `platform`**, defaulting to
  `process.platform`, injectable for tests as the factory's is. `addressing.platform` is not reused:
  it chooses the holder's address, so a test on Linux could not set it.
- **A signal request closes the console on Windows**, as the in-process adapter
  already does. That ends the shell even for `SIGINT`; Windows has no signal to
  deliver, and dropping the request would make the two paths differ.

## Boundaries

The code runs in the processes that own the PTYs: the holder and, for the
in-process adapter, the server. No authentication, project or session boundary
is touched.

## Risks

- A Windows terminal that never prints keeps its queued kill until the holder
  exits and its console closes. The in-process adapter behaves the same way.
  Killing by pid instead would leave the console open; accepted.
- Not run on Windows: the test drives node-pty's own Windows `kill` and
  `_deferNoArgs` over a real child process on Linux.
