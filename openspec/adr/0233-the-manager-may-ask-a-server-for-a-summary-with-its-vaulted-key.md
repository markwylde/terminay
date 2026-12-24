# ADR-0233: The manager may ask a server for a summary with its vaulted key

Status: accepted, supersedes ADR-0012 in part
Date: 2026-12-23
Supersedes: ADR-0012 in part

## Context

ADR-0012 keeps WebRTC in the session frame, and the manager only stores a device
key and lends it to the frame of its own origin. Showing whether each saved
server is on, and what it is doing, would then need a session frame, and usually
a workspace of about 4 MB, per server. A server is untrusted code (ADR-0011), and
the manager page holds every saved key. ADR-0047 left a host-readable activity
summary for servers no window is showing as an open item.

## Decision

The manager may use a vaulted key itself to open a **summary connection** to the
server that key belongs to. It verifies the server's pinned host key first.

- A summary is one small JSON object in a closed, versioned shape: counts,
  percentages, states and bot names. It carries no markup, image, address or free
  text, and a client checks all of it or uses none of it.
- A peer that has been given a summary can do nothing else. It is not a connected
  device and displaces none.
- The client asks; the server never pushes. Nothing in the app waits for an
  answer, and one server can affect only its own entry.

WebRTC for a session, pairing, bundle install and the workspace stay in the
frame. The rest of ADR-0012 stands.

Rejected: a hidden frame per server, which costs a loaded document for each; and
reading status from the hosted service, which would have to be told it.

## Consequences

- Script running in the manager could already use every vaulted key (ADR-0012);
  that reach is unchanged, but the manager now parses input from servers. New
  fields must keep to the closed shape, and never add content a server styles or
  scripts.
- Each listed server learns that the device is online and its address, so the
  user can turn this off for a server.
- The relay admits device clients on the manager's origin as well as on session
  origins.
