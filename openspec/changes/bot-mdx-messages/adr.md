# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-21
- Reviewer: Claude
- Change: bot-mdx-messages

## In-Force ADR Context Reviewed

- openspec/adr/0038-app-views-run-in-a-self-sandboxing-proxy.md - the frame message MDX runs in
- openspec/adr/0039-app-views-are-mirrored-from-the-controlling-client.md - precedent for committed guest scripts; messages are not mirrored
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md - the no-network policy
- openspec/adr/0093-bots-communicate-through-a-durable-message-log.md - MDX is stored in the one log
- openspec/adr/0177-a-bot-posts-in-another-bots-channel-only-when-mentioned-or-permitted.md - guest posts carry no MDX
- openspec/adr/0179-a-json-query-result-too-large-for-the-header-travels-in-the-body.md - compiled content travels as any large answer
- openspec/adr/0180-a-bot-banner-acts-only-through-actions-its-bot-declared.md - anything that acts stays in the banner
- openspec/adr/0197-an-mdx-preview-reaches-outside-only-on-a-gesture-made-in-it.md - the project preview's rule; a message follows the banner's
- openspec/adr/0220-a-bot-message-widget-is-drawn-from-known-parts-never-run.md - superseded in part
- openspec/adr/0225-nothing-caps-a-width.md - content takes the message's whole width
- openspec/adr/0226-one-appearance-chosen-by-data-tds-theme.md - the frame follows the appearance

## Repository-Level ADRs Created

- openspec/adr/0229-a-bot-messages-mdx-runs-in-the-banners-sandbox.md - message MDX is run in the banner's sandbox and cannot act

## Notes

Only the ADRs that bear on bot messages and bot-authored pages are listed.
