# ADR-0202: A kept host save yields a document-bound token for revealing or opening that file

Status: accepted
Date: 2026-12-13

## Context

ADR-0130 streams renderer bytes to a file through a native save dialog, and the renderer never receives the destination path. After saving a message attachment, people want to show the file in their file manager or open it. The host protocol already reserves `os.reveal { token }`, but nothing issues such a token. Returning the path would break ADR-0130 decision 3 and let renderer code reveal or open arbitrary paths. `os.open-external` deliberately refuses `file:` URLs. Bots can post arbitrary files, so a one-click open of any saved file would make a prompt-injected bot's attachment a one-click way to run code on the host.

## Decision

1. **A save the renderer asks to keep returns an opaque, random token when it commits.** `file.save.close` takes an optional `keep` flag. Only a kept save is issued a token, which maps to the destination the host chose and belongs to the server UI document's save registry. ADR-0130 is otherwise unchanged. The path still never leaves the host.
2. **Three closed actions accept the token, and nothing else does.** `os.reveal` shows the file in the OS file manager. `os.open-saved` opens it with the OS default application. `os.release-saved` drops the token. Each accepts only a token held by the requesting document. Reveal and open re-check that the destination is still a regular file.
3. **Open is limited to document and image types.** The host decides by the saved file's own name, which may differ from the suggested name. It opens only HTML, PDF, PNG, JPEG, GIF, WebP, SVG and Markdown files, and refuses every other type, so no executable, script, package or shortcut is ever launched.
4. **Tokens are bounded and short-lived.** There are at most 20 per document, and the oldest is dropped first. They are released on `os.release-saved`, and with the save registry when the document reloads, switches server, crashes or closes, and on quit. Tokens are never persisted.
5. **Refusals are generic.** An unknown token, a missing file, a refused type or a failed launch all answer the same way, and the answer names no path.

## Alternatives rejected

- **Return the saved path to the renderer.** It breaks ADR-0130's path rule and widens renderer authority to any path.
- **Open with `os.open-external` and a `file:` URL.** That would loosen the external-URL policy for every caller.
- **Issue a token on every commit.** Saves that never show a notification, such as from a bot's Files, would evict live tokens.
- **Open any saved file type.** A bot could hand the user a one-click launcher.

## Consequences

- The renderer can act on a file it just saved and asked to keep, and on no other path.
- A file the user moved, deleted or renamed to a refused type cannot be opened. The renderer only learns that the action was refused.
- A future host action that touches a saved file must take this token, never a path.
