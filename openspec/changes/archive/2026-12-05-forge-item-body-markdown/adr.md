# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-05
- Reviewer: Claude (issue #877)
- Change: forge-item-body-markdown

## In-Force ADR Context Reviewed

- openspec/adr/0106-forge-pull-requests-and-issues-come-from-pull-based-on-demand-forge-sources.md - forge sources, credentials stay in each extension, all forge traffic is HTTPS `fetch`
- openspec/adr/0063-a-forge-extension-may-ask-the-forge-cli-for-a-token-once-never-per-refresh.md - how sources obtain the token the image fetch reuses
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md - Markdown elsewhere in the app; not affected

## Repository-Level ADRs Created

- openspec/adr/0176-forge-images-are-fetched-by-their-source-and-cross-to-the-host-in-pieces.md - sources fetch item images with their own credential; bytes cross the 256 KiB extension message limit in pieces; only same-origin raster images are accepted

## Notes

- Rendering forge Markdown with `markdown-it` and admitting only `<img>` from HTML is a tactical choice recorded in design.md, consistent with the bot reply renderer.
