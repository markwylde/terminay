## Context

`EngineSummary` draws the Container engine card in Settings › Bots, and a compact form of it in a bot's recovery area. For an unavailable engine it draws `ENGINE_REASON_TEXT[reason]` and, in the full card, appends `status.detail`. The server fills `detail` for each reason with a fragment that says the same thing. The one fragment that adds anything is "Choose a local engine", sent with reason `not-running` when several engines are up and none is pinned; there the client's own sentence ("installed but not running") is wrong.

The Engine row draws `<Status status="offline" detail="unavailable" />` for every reason. Rule 39 gives eight status words, each with a mark. Offline's mark is a 10×2px line.

## Goals / Non-Goals

**Goals:** one explanation per reason, in sentences; a status word and mark that say what is needed.

**Non-Goals:** changing the design system's Offline mark, which every screen that shows a lost connection uses; changing the protocol or the server's `detail`.

## Decisions

1. **The client's words are the only words.** The card stops drawing `detail`. The client already has the reason and the candidates, so it can say everything `detail` says. Alternative: blank or rewrite `detail` on the server. Rejected: two places would still write the same message, and a client would still depend on the server's punctuation. This keeps the boundary as it is: the server decides availability and the reason, and the client only presents them. No privileged or security boundary changes.

2. **Several engines and no choice is told from the candidates.** When the reason is `not-running`, nothing is pinned and more than one candidate is available with an address (so each has a Use this engine button), the text is "More than one container engine is running. Choose the one bots should use." and the banner's title is "No container engine is chosen". With exactly one such candidate the engine is running but could not be used (the server reports every engine error as `not-running`), so the row says Failed and the text says to look for a problem on the server. This is read from the status the server already sends, so no new reason is needed. Choosing stays an explicit user action on the server's authority; the client only words it.

   Stopping a chosen engine can remove its socket, which the server reports as `not-installed`. A chosen engine is therefore never called missing: it reads as `not-running`.

3. **The status word follows the reason, from the eight words (rule 39).** Needs you covers being blocked on the user; Stopped is an engine that is not running; Failed is a platform that can never run bots, or an unavailable engine with no reason. A chosen engine keeps its name as the value.

| State | Status | Value with no engine |
|---|---|---|
| `not-installed` | Needs you, install an engine | None found |
| several running, none chosen | Needs you, choose an engine | None in use |
| one running, could not be used | Failed | None in use |
| `not-running`, or a chosen engine's socket is gone | Stopped | None in use |
| `permission-denied` | Needs you, allow access | None in use |
| `remote-engine` | Needs you, use a local engine | None in use |
| `unsupported-engine-mode` | Needs you, use a supported engine | None in use |
| `engine-changed` | Needs you, confirm the engine | None in use |
| `unsupported-platform` | Failed, unsupported platform | None in use |
| no reason | Failed | None in use |

   Alternative: redraw the Offline mark. Rejected: the word would still be wrong, and the mark is shared.

4. **Both live as pure functions in `botsModel.ts`**, so every reason is unit-tested without a browser, and the card, the recovery card and the banner use the same words. `ENGINE_REASON_TEXT` moves there from `useBotEngine.ts`. Two sentences change so each says what to do once: a remote engine ("The server’s Docker or Podman settings name an engine on another machine. Change them to a local socket, then check again.", since discovery stops at a remote setting before it looks for local sockets) and an unsupported mode ("Bots cannot use this engine’s mode, such as rootless Docker. Use rootful Docker or Podman, then check again.", since the reason also covers modes other than rootless Docker).

## Risks / Trade-offs

- [The protocol allows an unavailable engine with a null reason] → both functions have a fallback: "The container engine cannot be used. Check again." and Failed. Unknown reasons are rejected by the decoder.

## Migration Plan

None: client-only presentation. Rollback is reverting the change.

## Open Questions

None.
