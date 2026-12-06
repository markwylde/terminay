# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: Terminay agent (DeepSeek V4.1 Flash)
- Change: markdown-preview-links-stay-in-app

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md: file content is untrusted; a preview must not navigate the privileged workspace or make it address its own origin.
- openspec/adr/0020-per-operation-canonical-roots.md: a file operation resolves its root per operation; the preview reuses the panel's already-resolved project root.
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md: previews are sandboxed and never run file-provided script; the fix only changes link/asset routing, not the sandbox.
- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md: the project root passed to the preview is a panel parameter, not a new authority or identity.
- openspec/adr/0050-a-project-reaches-its-repositorys-worktrees-through-server-resolved-folder-roots.md: root-relative references follow the same folder/project root the panel already validates.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md: the File Viewer Markdown preview is a view over the panel's own session; link handling belongs to the view.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md: a grant tab disables local links; the preview keeps intercepting its links and opens nothing.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

The MDX preview's equivalent link governance is already specified in `openspec/specs/mdx-browser-runtime/spec.md`, and a Markdown or MDX preview link lands in the same Documentation presentation; this change brings the File Viewer Markdown preview to the same rule and records no new durable decision.
