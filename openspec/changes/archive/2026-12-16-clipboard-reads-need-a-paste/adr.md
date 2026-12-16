# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-03
- Reviewer: Claude (bot workflow for #742)
- Change: clipboard-reads-need-a-paste

## In-Force ADR Context Reviewed

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - server UI is untrusted code; Desktop exposes a minimal preload
- openspec/adr/0113-dropped-files-are-a-streamed-scratch-write-on-the-terminals-own-server.md - copied files pasted into a remote terminal are read through bounded parts
- openspec/adr/0132-desktop-pastes-into-a-bot-desktop-through-the-terminal-paste-bridge.md - the desktop viewer reads through the same bridge on its paste shortcut
- openspec/adr/0133-a-selected-control-desktop-synchronizes-clipboard-text.md - clipboard sharing has its own capability gate, unchanged
- openspec/adr/0112-terminal-output-may-write-but-never-read-the-viewing-devices-clipboard.md - clipboard reads are never ambient

## Repository-Level ADRs Created

- openspec/adr/0162-a-server-ui-reads-the-clipboard-only-for-a-paste-the-host-saw.md - the main process arms a one-shot, short-lived read grant from trusted paste input

## Notes

ADR-0162 supersedes only ADR-0132's consequence that Edit › Paste is best effort; the bridge and its callers are unchanged, and the host now enforces the gesture ADR-0132 assumed.
