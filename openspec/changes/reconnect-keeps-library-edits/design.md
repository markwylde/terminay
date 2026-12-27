## Context

`useLibraryAutosave` memoises `LibraryAutosave` on its source, and the source on the application client. A reconnect therefore drops the store. A desktop-remote connection, and a reconnect whose first attempt failed, also remount the whole workspace, Settings window included.

Everything here is renderer-side. The boundary that matters is the server one: a library edited for one server is only ever sent to that server.

## Goals / Non-Goals

**Goals:** unsaved macro and workflow edits survive a client replacement and a workspace remount; the header never says Saved over lost edits; no edit reaches another server.

**Non-Goals:** keeping edits across an app restart or page reload; other Settings pages' client fallback.

## Decisions

1. **The store is keyed by library and server id, and the adapter is swapped under it** (`LibraryAutosave.rebind`), as #1169 carried automation and bot editors over. A source that is absent (between drop and reconnect) keeps the store. This changes decision 1 of the earlier autosave change ("a new client gets a new store") only for the same server; another server still gets its own. *Alternative:* keep one client alive across reconnects; rejected, every other Settings reader needs the new one.
2. **A save that fails on a replaced client is made again on the current one**, so a send still unanswered when the new connection arrives is not left as a refusal. A stale answer is rebased as usual, which covers a send the server did apply. A refused reset is not run by itself; a replace command takes the store's adapter, so Try again runs it on the current client, never one captured earlier.
3. **`resume()` sends what is held**: a refused save, and any waiting edit. While the caret is in any field nothing waiting is sent, because half-typed text must not run; it is sent when left, which closing the editor also does. *Alternative:* test for an autosave group; rejected, workflow prompts and macro choices have none.
4. **Server id and client are passed to Settings as one pair.** The selected connection falls back to another server's client while it is out of reach, so the libraries get the client of the server shown, or none. Settings keeps showing that server while it is still attached, so a dropped connection does not move it, and its unsaved edits, to another one.
5. **Stores with unsaved edits are retained in a module-level map** when their editor unmounts, as unsaved file drafts are. A remounted workspace reopens Settings on an attached server the map holds one for; Settings opens where it was last left, and the store is rebound and resumed. Memory only. *Alternative:* lift Settings above the remounted tree; rejected, a much larger change to how windows are held.

## Risks / Trade-offs

- [A server removed while it has unsaved edits] → Its store stays in memory until the window goes; nothing is sent elsewhere.
- [The reopened Settings shows the first item, not the one edited] → The edit is unchanged and marked; accepted.
- [A save the server applied before the drop added workflow steps] → The resend gives those steps new ids; the content is the same.
- [The person closes nothing and the server never returns] → The header says Not saved, and closing Settings asks, as today.
