## Context

`readClipboardImagePath` in `electron/main.ts` turns an image-only clipboard into a file a Local terminal can be handed. It wrote to `path.join(app.getPath('temp'), 'terminay-clipboard')` with `mkdirSync({ recursive: true })` and `writeFileSync`, so on Linux the folder is `/tmp/terminay-clipboard`: created `0755` (or adopted as-is if someone else made it first), with files `0644`, and nothing ever removed them.

The server already solved the same problem for browser and remote pastes. `packages/server-core/src/scratchDirectory.ts` (`ensureScratchDirectory`) makes a directory `0700` and refuses it if it is a link, not a directory, owned by another uid, or reachable by group or other. `writeClipboardImage` then opens each file with `wx` and `0600`. Desktop never adopted it.

Boundary crossed: the local account boundary on a multi-user host. A Local terminal runs as the person's own account, so a path inside that account's private data is still usable by it; no other account should see the bytes.

## Goals / Non-Goals

**Goals:**

- Desktop clipboard images are readable only by their owner and live somewhere no other account can create or replace.
- They do not pile up: anything older than 24 hours is deleted.
- A regression test that fails on the previous behaviour.

**Non-Goals:**

- Server-side clipboard and drop scratch (`terminay-<uid>/…`), already private, and its retention (ADR-0023 leaves that to the OS cleaner).
- Any change to the paste preference order, the renderer, preload or protocol, including a visible message for a failed Local paste.

## Decisions

1. **Location: `<userData>/clipboard-images`.** `userData` is Terminay's per-account data directory (namespaced for tests, and relocatable with `--user-data-dir`, so it is checked rather than assumed private; see 2). Alternatives: the per-account server scratch root (`<tmp>/terminay-<uid>`) would also be safe, but `/tmp` may be a small tmpfs and is wiped at boot under paths the person may still have in scrollback; `userData` keeps the image until the sweep. A per-launch `mkdtemp` folder (the issue's suggestion) adds nothing over a checked fixed directory inside a private parent, and would scatter images across launch folders that the sweep then has to walk; one fixed folder makes both the check and the sweep simple.
2. **Reuse `ensureScratchDirectory`** for create-and-check rather than a second implementation. It creates with `0700` and refuses links and non-directories everywhere, and on POSIX also other owners and group/other bits. Because `clipboard-images` is outside the scratch root, `ensureScratchDirectory` checks only the last folder, so Desktop additionally checks the data directory on POSIX: owned by this account and not writable by group or other. Otherwise another account able to write `userData` could rename `clipboard-images` between the check and the `open`. On Windows the mode and owner checks do not apply; `userData` is in the user's own profile.
3. **Exclusive `0600` create**: `open(path, 'wx', 0o600)`, as the server does, so an existing name (a link included) is refused rather than written through.
4. **Retention: 24 hours by modification time, swept at start and before each write.** A pasted screenshot is usually read by the command or agent within minutes; a day leaves room for a session that is picked up later without letting images accumulate. Sweeping before each write keeps the folder bounded during a long-running session; sweeping at start covers someone who never pastes again. The sweep only removes regular files named `clipboard-*.png` (checked with `lstat`, so links are neither followed nor removed). It never creates the directory, and it deletes nothing unless the directory passes the same checks a write would (a read-only check, so a missing or unsafe directory is simply skipped). Every failure is swallowed: a sweep that cannot delete a file must not block a paste or crash startup. The startup sweep runs after `app.whenReady()`, so after `userData` has been set, and is not awaited.
5. **Remove what earlier versions left in `<tmp>/terminay-clipboard`, carefully.** Those images stay world-readable after an upgrade until the OS clears tmp, so Desktop removes them once at start (`removeLegacyDesktopClipboardImages`). Because another account may control that path, it enters the folder only if `lstat` shows a real directory owned by this account, deletes only `clipboard-<uuid>.png` regular files owned by this account (`unlink` on a swapped-in link removes the link, never its target), then tries `rmdir`. Anything else is left for the OS cleaner. It is a one-off migration, so it lives in this change and the code, not in the main spec.
6. **Testable module.** The write and the sweep live in `electron/desktopClipboardImage.ts` with no Electron import; `main.ts` passes `app.getPath('userData')`. `electron/desktopClipboardImage.test.ts` runs under `node --test` in `test:workspace-models`.

## Risks / Trade-offs

- [A path pasted more than 24 hours ago stops resolving] → Acceptable for a scratch copy of a clipboard; the person can paste again. Stated in the spec.
- [`userData` paths are long and, on macOS, contain a space (`Application Support`)] → The inserted path is already shell-escaped.
- [A misconfigured `userData` that is group-writable makes pasting images fail] → The failure is the safe outcome. Like every other Local paste failure today (`pasteTerminalClipboard` refocuses and inserts nothing), the renderer shows no message; Electron logs the refusal to stderr. A visible notice for Local paste failures would be a renderer change across all failure kinds and is out of scope.

- [Only the data directory is checked, not its ancestors] → An account able to write a parent of `userData` could swap the whole data directory between check and write. That requires a misconfigured home directory and would already expose every other Terminay state file; accepted.

## Migration Plan

Images earlier versions left in `<tmp>/terminay-clipboard` are removed on first start as described in decision 5. New pastes go to the new folder from the first launch of this version. Rollback restores the old behaviour; files in the new folder are harmless.

## Open Questions

None.
