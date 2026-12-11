# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-11
- Reviewer: Claude (bot workflow for #1016)
- Change: mdx-preview-links-need-a-gesture

## In-Force ADR Context Reviewed

- openspec/adr/0005-sandboxed-origin-bound-client-hosts.md - server UI is untrusted; downloads and windows are host-governed
- openspec/adr/0011-security-trust-boundary-model.md - browser messages from untrusted content need a validated payload and a user gesture
- openspec/adr/0038-app-views-run-in-a-self-sandboxing-proxy.md - untrusted HTML runs in an opaque-origin proxy that checks activation in the view; MDX keeps its own host
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md - project files are untrusted; the HTML preview's link checks
- openspec/adr/0130-desktop-saves-renderer-bytes-through-a-streamed-host-save.md - preview downloads are saved through the governed host save, unchanged
- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - bot banners keep their own link check, unchanged

## Repository-Level ADRs Created

- openspec/adr/0197-an-mdx-preview-reaches-outside-only-on-a-gesture-made-in-it.md - an MDX preview's link and download requests need a gesture made in the preview, a credential-free web URL and one action per gesture, and the host's fetch is anonymous

## Notes

ADR-0197 reuses the HTML preview's URL check and does not change the ADR-0038 proxy, so nothing is superseded.
