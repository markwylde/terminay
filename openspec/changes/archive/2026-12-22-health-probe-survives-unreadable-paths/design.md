## Context

`ServerHealthServer.handle` parses `request.url` with `new URL()` outside any
`try`. Node's HTTP parser accepts targets the URL parser rejects (`//`, `//[`,
`http://[`). The listener crosses the unauthenticated network boundary.

The other HTTP listener, `LocalUiServer`, parses inside a `try` in both its
request and upgrade handlers. The direct signaling relay compares the raw path
and never parses it. The control, approval, holder and capture listeners are
local sockets that take no URL.

## Goals / Non-Goals

**Goals:** no request path can stop the server through the health port.

**Non-Goals:** changing which readable paths the probe serves; changing the
other listeners, which already contain the failure.

## Decisions

Catch the parse failure where it happens and answer `400` with the probe's
usual security headers. Comparing the raw string instead was rejected: it would
change how query strings and absolute-form targets are read. A process-wide
`uncaughtException` handler was rejected: it hides faults and leaves the request
unanswered.

The method check moves ahead of path parsing, so a refused method is `405`
whatever its target. The `400` body is fixed and never echoes the target.

A protocol-relative target the parser accepts, such as `//x/healthz`, keeps
reaching the probe route: it discloses nothing `/healthz` does not.

## Risks / Trade-offs

A probe that sends an unreadable path gets `400` rather than `404` → no
orchestrator sends one.
