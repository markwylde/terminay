# ADR-0229: A bot message's MDX runs in the banner's sandbox, with no way to act

Status: accepted
Date: 2026-12-21
Supersedes: ADR-0220 in part

## Context

ADR-0220 drew a bot message's HTML from a closed set of parts and rejected a
sandboxed frame per message, because no message needed a script. In use the set
proved too small: a bot could not style, draw or animate what its user asked
for. The product's owner decided that a bot may embed whatever it wants in a
message, in a sandboxed frame.

ADR-0038 gives such a frame, ADR-0042 a policy with no network, and ADR-0180
shows both carrying a page a bot wrote.

## Decision

1. **A message may carry MDX beside its text, and it is run.** This supersedes
   ADR-0220 points 2 and 3. Point 1 stands: the text alone must make sense, and
   is what notifications, search and excerpts use. Point 4 stands: an edit is
   never an alert.
2. **It runs in the ADR-0038 proxy with the ADR-0042 no-network policy**, the
   same frame and policy as a banner. None of it is given to the workspace page.
3. **It cannot act.** The workspace accepts its start-up, its size and a request
   to open a link, which needs a recorded gesture. Anything that acts for the
   user stays with the banner's declared actions (ADR-0180).
4. **The server compiles it when it is posted, on a worker thread with a
   deadline, and never runs it.** MDX that
   does not compile is refused to the bot. `react` is the only import, and it
   comes with the frame.
5. **Only frames near the visible messages exist.**

## Rejected alternatives

- **A larger closed set of parts.** Every new wish needs a client change.
- **The Documentation preview's frame.** It allows the network and storage,
  which a project's own document may have and a message may not.
- **Making the message's text MDX.** Plain text would have to be valid MDX, and
  a workflow tag needs live data the sandbox must not reach.
- **Compiling in the client.** It ships a compiler to every client and shows
  the bot's mistakes to the user.

## Consequences

- A message can look like anything, inside its own box and under its bot's name.
- After a real click, hostile MDX can open links for the few seconds the browser
  counts it, at most one a second, as a banner can; at any time it can try to
  navigate itself. ADR-0038 records that a browser may connect before the proxy
  refuses, and that Chromium does not enforce `webrtc`. Both apply here.
- A script that never yields can stall the window, as a banner's can.
- React is part of what each frame loads, and its committed bundle is rebuilt
  when React is upgraded.
