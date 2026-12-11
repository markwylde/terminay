## Context

The file viewer reads whole-file text through `FileViewerGateway.readFileText`, which (in `createServerFileGateway`) fetches bytes in ranges and decodes them with `new TextDecoder()`. That decoder is non-fatal and strips a leading BOM. Saves send editor text to the server file session (`editSession`), which stores `TextEncoder().encode(text)` and writes it atomically, so any byte the decoder did not round-trip is lost. Text saves go two ways: `FilePanel.saveCurrentFile` through `fileGateway.saveFile`, and the Documentation view (ADR-0064), which calls `fileViewerClient.editSession`/`saveSession` directly. The server's text/binary classification (`classifyPreview`) inspects only an 8 KiB prefix. After a save, `saveCurrentFile` re-reads with the same lossy decoder and compares strings, which always matches.

Boundaries: no preload, protocol or server change; the renderer still talks only to the server file surface (ADR-0192). The panel narrowing a server "text" classification to HEX crosses the server-owned capability classification boundary in one direction only: it can make a file less editable, never more, and only inside that panel.

## Goals / Non-Goals

**Goals:**
- A whole-file text save from Text or Documentation round-trips every byte the user did not edit, including a leading BOM.
- A file that is not valid UTF-8 is never offered as editable text and never rewritten from replacement characters.

**Non-Goals:**
- Other encodings (Latin-1, UTF-16) as editable text.
- Changing the server's 8 KiB classification sample.
- The large-file performant engine's sparse saves, which write byte ranges. Its hand-off to Monaco already decodes strictly; the panel only separates the BOM from that text (Decision 2).
- HEX views of a text draft (`draftBuffer.getBase64` shows the draft's encoding without the BOM) and HEX→Text draft transitions (`draftBuffer` decodes lossily). Both are draft presentation paths outside the read/save round trip this change fixes, and the server gateway cannot save HEX edits.
- The ranged `readFileTextWindow` path, whose `invalidEncoding` behaviour is specified separately.

## Decisions

1. **Strict decode in one helper.** `src/services/fileViewer/textEncoding.ts` exports `decodeFileText(bytes) → { text, byteOrderMark }` using `TextDecoder('utf-8', { fatal: true, ignoreBOM: true })`, removing one leading U+FEFF and reporting it; it throws `FileTextDecodeError` on malformed input. It also exports `withByteOrderMark(text, byteOrderMark)` (BOM prepended unconditionally when the flag is set, so a file whose text itself starts with U+FEFF round-trips) `sameFileTextContent`, and `asUndecodableTextInfo`/`presentFileInfo` for the HEX presentation. *Alternative:* keep U+FEFF in editor text — rejected (ADR-0199).

2. **The BOM travels with the draft, not the gateway.** `readFileText` returns `FileTextContent { text, byteOrderMark }`. `FilePanel` stores the flag in a ref every time it replaces the draft from a whole-file read, adds it to the text save payload (`{ kind: 'text', text, byteOrderMark }`), and prefixes U+FEFF to the text it sends from the Documentation save and autosave paths. `serverFileGateway.saveFile` sends `\uFEFF + text` when the payload asks for it. *Alternative:* a per-path record in the gateway closure — rejected: the gateway is rebuilt on reconnect (its `useMemo` dependencies change) and Documentation saves bypass it.

3. **Post-save check covers the BOM.** `saveCurrentFile` reads back with the strict `readFileText` and requires the read-back BOM plus text to equal the payload's BOM plus text (so a draft that itself starts with U+FEFF in a file without a BOM, which writes the same bytes as a BOM file, still passes); otherwise it throws the existing "disk contents did not match" error and the draft stays dirty. Documentation saves and autosaves keep their existing contract, which has no read-back check (they go through the panel's own session, ADR-0064); they carry the BOM in the text they send.

4. **Only a steady file is declared undecodable.** Ranged reads are not one snapshot, so a file being written can be cut inside a character. `readFileText` retries (up to three reads) when decoding fails and the file's size or mtime changed during the read, or the read came back short, and throws `FileTextDecodeError` only for bytes read from a file that stayed the same.

5. **HEX fallback in the panel, sticky per disk state.** On `FileTextDecodeError` from any whole-file text load (initial load effect, watch-driven reload of a clean file, Reload from disk), `FilePanel` records the file's path, size and mtime as undecodable, replaces its `FileInfo` with `asUndecodableTextInfo(info)` (`isBinary: true`, capabilities `isBinary: true`, `canEditText: false`, `previewKind: 'hex'`, `preferredMode: 'hex'`, `safePreview: false`), and sets the mode to HEX. Every later `FileInfo` the panel applies from the server (load, watch refresh, reload) passes through the same override while path, size and mtime still match, so a watch event cannot flip the panel back to Text; a changed file is decoded afresh. The load effect re-checks the record after awaiting settings so the default-mode write cannot overwrite HEX. A decode failure is handled before the "keep content after a later failed read" guard, so it never surfaces as a load error. An edit made while the read was in flight wins over the fallback, as it does over a successful read (the external-change conflict is raised instead). The fallback marks the content not loaded, so the stale text draft cannot be saved over the file; the HEX view's byte read loads it again. Grant tabs (ADR-0160) take the same path and stay read-only. *Alternative:* a read-only text view with replacement characters — rejected (ADR-0199).

## Risks / Trade-offs

- [The panel's HEX override disagrees with the server's classification] → only within the panel, only toward less editing, and dropped as soon as the file's size or mtime changes.
- [A dirty draft whose file becomes undecodable on disk] → unchanged conflict flow: the user chooses Reload from disk (which then shows HEX) or Keep local edits (whose save writes the draft's own UTF-8 and BOM).
- [Two whole-file decodes per save] → as before; only the decoder flags differ.

## Migration Plan

None: client-only behaviour change, no stored data.

## Open Questions

None.
