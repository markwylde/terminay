## Context

The manager at `app.terminay.com` knows a bookmark (label, origin, timestamps) and holds each server's non-extractable device key in a vault, which it lends to that server's session frame. All WebRTC runs in the frame, and reaching even a word of status means mounting the server's whole bundle.

What exists already and is reused:

- The bootstrap `api` lane answers JSON requests before any application connection, and `/api/invites/*` already spends a peer-bound ticket there.
- The device join, signed offer transcript and challenge need no change.
- ADR-0047 removed connections to servers a window is not showing, and left "a host-readable activity summary for servers no window is showing" open. This change answers it for the web manager. (Some main specs still mention attached connections; `one-window-one-server` removes that wording, so it is left alone here.)
- Activity, workflow, bot and workspace services hold every count in memory. Host counters come from the readers behind host stats. Disk **space** is not read anywhere: the existing disk figure is throughput.

Constraints: a server is untrusted code (ADR-0011); the manager's page holds every saved key and refuses string markup through Trusted Types; the relay admits browsers only on a session host from that same origin.

Approved design: https://claude.ai/artifact/DgjfFHWcvNBPJQy1gwN4VG

## Goals / Non-Goals

**Goals:** a list that is instant, says which servers are on and what needs the user, costs a few kilobytes per server, and cannot be harmed by a hostile server. Every decision the owner approved in the design.

**Non-Goals:** syncing order, colour, icon or live status; bot pictures; titles or names of workflows, projects or terminals; free text from a server; a server-side switch; summaries in Desktop; attached transports on the web.

## Decisions

**1. The manager opens the summary connection itself.** It joins, verifies the offer against the pinned host key, proves the device key, and keeps that one connection while the list is shown. This crosses the *manager ↔ vaulted credential* boundary, which until now only lent keys. It adds no reach: ADR-0012 already accepts that script in the manager page can use every vaulted key. A summary is parsed by one small checker and nothing the server sends runs. *Alternative:* a hidden session frame per server, which keeps signing at the session origin. Rejected: one document, service worker and storage partition per server stays loaded on a phone while the list is open, and the manager must not frame more than one session.

**2. A request on the `api` lane, not a new channel.** This crosses the *unauthenticated bootstrap ↔ authenticated server state* boundary, by spending a ticket. `/api/summary` sits beside `/api/invites/*`. The approved design page drew a separate channel; the behaviour is the same, an older server needs no negotiation (it answers `Not found`, which is how the client knows to say "Update it to see status"), and no channel is added to every ordinary connection.

**3. The client asks again every 10 seconds; the server never pushes.** The first request spends the ticket and marks the peer as a summary peer. The server therefore needs no timer per watcher and stops as soon as the client does. This is a poll (ADR-0028): the owner approved a fresh summary every 10 s in the design of 2026-12-23. It runs only while the list is visible. *Alternative:* push on change. Rejected: CPU has no change event, and a hostile or busy server would set the rate.

**4. A summary peer is a third kind of peer.** It crosses the same boundary as decision 2, and more narrowly than an application does. The ticket is spent and the peer marked in one synchronous step, before any host read, so a workspace request in the same instant cannot also succeed; the peer is checked again before the answer is sent. Peer state goes from unauthenticated to either application or summary and never between them. Summary peers live in their own registry in the peer host, outside the handshake map, live windows and device presence, so counts, window limits, notices and the "remote device connected" trigger are untouched. Limits: one per device, 16 in all, closed after 30 s without a request, on revocation, and when exposure stops. The registry is shared by a server's hosted and direct hosts, as device presence is. All six channels still open, because the host treats them as one peer; the client leaves the others unused.

**4a. Pinned ICE ports.** A server with an advertised address or fixed ICE port has 4 UDP ports for every peer. Sixteen waiting summary peers would leave none for a workspace. Such a server closes a summary peer as soon as it has answered. A client whose connection is closed after a good summary keeps the values and connects again no sooner than 60 s later.

**5. The summary service.** `packages/server-core/src/serverSummary` builds the object from injected readers, so it is tested without a host. CPU comes from `os.cpus()` alone. With no reading from the last 60 s it takes two, 250 ms apart. The full host-stats reader is not used, because on macOS it starts `netstat` and `ioreg`; memory gets a reader of its own beside it (`/proc/meminfo`, or one `sysctl`). Disk uses `statfs` on the data root, with total as used plus available, matching `df`. One result is shared for 5 s. Each read has 2 s and is single-flight: `statfs` cannot be cancelled, so a hung one is left alone and not repeated.

**6. One checker, two copies, shared vectors.** The shape and its checker live in `packages/protocol`; terminay.com carries a JavaScript copy because it takes no build from here. A JSON file of accepted and refused summaries is kept in both repositories and run by both test suites, as account records already do.

**7. Shape.**

```json
{"v":1,"cpu":23,"memory":{"used":41,"total":68},"disk":{"used":480,"total":1000},
 "projects":4,"busyTerminals":3,
 "workflows":{"active":3,"shown":[{"done":4,"total":9,"state":"needs-you"}]},
 "bots":{"running":3,"shown":[{"name":"Terminay","state":"working"}]}}
```

`cpu`, `memory` and `disk` may be null; memory and disk are in bytes. The 4096-byte limit is on the UTF-8 length of the message on the lane. Forty characters means Unicode code points. Titles are left out because a server chooses them and the list shows many servers at once. Bots travel as names, and the app draws each critter from the name with `@markwylde/chara`, so no image or SVG from a server reaches the manager. A later field needs version 2, which the client must ask for: `/api/summary` takes `{ticket, version: 1}` first and `{version: 1}` after.

**8. The relay answers device clients on the App Server host.** This crosses the *App Server ↔ Session Server* boundary of ADR-0136, for signaling only. The manager's `connect-src` is `'self'`, deliberately. Rather than widen it to every session host, the manager joins through `/signal` on its own origin. The relay admits that host only with the App Server as `Origin`, and only for `device-join`, `device-answer`, `device-ice` and `device-complete`. The session id is already in each message. Joining proves nothing by itself: the server still checks the device proof.

**9. Scheduling in the client.** Four at a time, visible rows first; at most 16 held; 8 s to a first answer, then Offline; a failed server is retried after 15 s, doubling to 5 min, while the list is visible. That retry has no last attempt, so it is a poll under ADR-0028: the owner approved a back-off of up to 5 minutes with the design on 2026-12-23. No event tells a page that a server came online. A server without summaries is closed at once and asked again only when the list is next shown. Everything closes when the page is hidden or a session is framed. A joining device replaces its own handshake in progress, so a summary could end a session being opened in another tab: a framed server holds a *shared* Web Lock for its origin, so two tabs may frame it, and a summary takes an *exclusive* one only if it is free. A row that cannot get it says "Open in another tab". Opening never waits, and where Web Locks do not exist summaries run without them.

**10. List preferences are a separate record.** `terminay-server-list-v1` holds the order and each origin's colour, icon and live status. Bookmarks keep their closed shape: an older cached app drops a bookmark with an unknown field. Servers with no place in the order follow, most recently opened first. Synced records also have a closed shape shared with Desktop (ADR-0231), so these stay on the device for now.

**11. Page.** Plain modules and DOM nodes, no framework and no string markup, split into list, detail, setup, header and summary client. Critters come from `createAvatarTree`, whose nodes are built with `createElementNS`; `createAvatar` returns a string, which Trusted Types refuses. The header menus join their button with no gap (AGENTS.md rule 27). Colours and icons are fixed sets (blue, teal, purple, orange, pink, green, grey; laptop, desktop, server, cloud, home, build box). A row shows at most 4 rings and 3 critters, then "+N". A figure of 90% or more is highlighted. Yellow means running or busy and never offline. Values from a server appear under "Reported by the server", in the details, with the number of open projects. A notice about a server (sign in to open it, a rename that failed) shows in its row, as now, and in its details.

**12. Appearance.** The manager is dark today. Terminay is dark until a person chooses otherwise (ADR-0226), and that choice lives in each session origin, where the manager cannot read it. The manager therefore keeps its own Dark, Light or System choice, dark by default, as a small control under the list.

| Row state | Second line | Third line |
| --- | --- | --- |
| Summary received | Online, "3 busy" | CPU, Mem, Disk and critters |
| Asked, no answer yet | Checking… | Last opened |
| No answer in 8 s | Offline | Last opened |
| No summaries on this server | Online | Update it to see status |
| Summary refused by the checker | Online | Status not readable |
| Device revoked (signed refusal) | Removed | Pair again to use it |
| Offer signed by another host key | Identity changed | Pair again to use it |
| Framed in another tab | Open in another tab | Last opened |
| Live status off | Status off | Last opened |
| Synced, not paired here | Synced | Not opened on this device yet |

## Risks / Trade-offs

- [Every contacted server learns the device is online and its address] → Live status can be turned off per server, and the switch says so. On by default, as approved.
- [A hostile server lies] → it can only misstate its own row, which is labelled as its own report.
- [A hostile server crafts SDP or floods the lane] → the offer must verify against the pinned key; the lane closes on the first message over 4 KB; one outstanding request per peer, and any message that answers no request is ignored.
- [More load on the relay and STUN] → about one join per server per visit, inside the existing limit of 20 joins per 10 s per address and server.
- [An older server keeps a closed summary peer in one of its 4 handshake slots for up to 60 s] → the client closes explicitly, and asks once per visit to the list.
- [A phone loses its connections in the background] → they close when hidden and are remade on return; the last values are dimmed until then.
- [Device "last seen" moves without the workspace being opened] → true, since the device did contact the server.

## Migration Plan

Either repository can ship first. With an old web app nothing asks; with an old server the row says to update it. Rolling back the web app leaves the bookmarks as they were and the preferences record unread.

## Open Questions

None.
