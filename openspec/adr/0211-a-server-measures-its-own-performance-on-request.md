# ADR-0211: A server measures its own performance on request; Desktop's snapshot stays Local-only

Status: accepted
Date: 2026-12-16
Supersedes: none

## Context

The Performance Log was built as a Desktop main projection for the embedded
Local server: startup timeline, Electron process samples and per-terminal
usage, refused to any window bound to a remote profile because a window presents
one server and Desktop's processes and Local terminals are not that server's
data (ADR-0047). A remote user
therefore had no way to see what their remote terminals were costing
(issue #1191). Process CPU and memory raise no change events, and ADR-0028
forbids a new sampling timer without the owner's recorded approval.

## Decision

1. Every Terminay Server answers a read-scoped `server-performance.snapshot`
   query under the `server-performance.v1` capability with a bounded
   measurement of its own process and its own terminals' process trees.
2. The server measures only when asked, over a bounded window, and shares one
   in-flight measurement between concurrent requests. It holds no timer.
3. The per-terminal sampler lives in `server-core` and is the one
   implementation Desktop main and every server use. It never reads titles,
   arguments, working directories, environment values or PTY bytes.
4. Desktop main's host snapshot remains Local-only. A remote-profile window or
   a browser host reads performance from its own server over the protocol,
   never from Desktop main.

## Alternatives rejected

- **Desktop main proxies a remote measurement into its host snapshot.**
  Desktop is a protocol-blind shell (ADR-0047) and cannot read a remote
  machine's process table.
- **A live watch stream like host stats.** It needs a sampling timer, which
  ADR-0028 allows only with the owner's recorded approval; on-demand
  measurement with Refresh needs none.
- **Give a remote window Desktop's own process samples.** They describe the
  wrong machine and cross the window's one-server boundary.

## Consequences

- Remote and browser Performance Logs show point-in-time values with an
  explicit Refresh; live remote charts would need an owner-approved poll.
- Any read-scoped client of a server can see its terminals' resource usage,
  which is no more than the session and project identities it can already
  list.
- Changes to the sampler apply to Local and remote alike.
