## Why

Saving a text file in the file viewer can silently change bytes the user never touched (#1033). Open a BOM-prefixed `.csv`, change one character and save: the BOM is gone. Open a mostly-ASCII Latin-1 file whose first non-ASCII byte lies past the server's 8 KiB classification sample, edit it and save: every byte that is not valid UTF-8 is now `EF BF BD` (U+FFFD). Nothing warns the user, and the post-save check passes because it reads the file back through the same lossy decoder.

The cause is in the client: the file gateway decodes whole-file text with a non-fatal `TextDecoder`, which strips a leading BOM and replaces malformed sequences, and the server's binary sniff inspects only the first 8 KiB, so it cannot catch a late invalid byte.

## What Changes

- Whole-file text reads decode UTF-8 strictly (`fatal: true`, `ignoreBOM: true`) and report whether the file began with a BOM. A file that is not valid UTF-8 never becomes editable text.
- A file the server classified as text that fails strict decoding is shown in HEX, as binary data is, on first open, after an external change, and on Reload from disk. It is not treated as a load failure.
- The BOM is kept out of the editor's text and travels with the panel's draft; every text save of that draft (Text and Documentation) writes the BOM back first, so a BOM-prefixed file keeps it and a file without one never gains one.
- The check after a save compares both the text and the BOM it reads back, so a save that dropped or added a BOM fails the check and the draft stays dirty.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `file-viewer`: adds requirements that a text save keeps the file's encoding bytes (BOM kept, the post-save check covers it) and that a text-classified file that is not valid UTF-8 is shown in HEX.

## Impact

- New `src/services/fileViewer/textEncoding.ts` — strict decode, BOM-aware encode, typed decode error, and the HEX presentation of an undecodable file.
- `src/types/fileViewer.ts` — `readFileText` returns `{ text, byteOrderMark }`; the text save payload carries `byteOrderMark`.
- `src/services/fileViewer/serverFileGateway.ts` — strict `readFileText`; `saveFile` writes the BOM a payload asks for.
- `src/components/file-viewer/FilePanel.tsx` — keeps the draft's BOM flag, sends it on Text and Documentation saves, checks it after a save, and falls back to HEX on decode failure in every whole-file load path.
- New `scripts/file-viewer-save-encoding.test.mjs`, wired into `test:scripts:built`.
- No protocol, server, or preload change.
