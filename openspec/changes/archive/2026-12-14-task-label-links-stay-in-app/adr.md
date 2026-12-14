# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-14
- Reviewer: Terminay agent (DeepSeek V4.1 Flash)
- Change: task-label-links-stay-in-app

## In-Force ADR Context Reviewed

- openspec/adr/0011-security-trust-boundary-model.md: file content is untrusted; a rendered task label must not navigate the privileged workspace or make it address its own origin.
- openspec/adr/0042-file-previews-that-run-script-use-the-app-view-sandbox.md: previews are sandboxed and never run file-provided script; this change only routes links, not sandboxing.
- openspec/adr/0049-a-folder-groups-panels-and-is-not-an-identity-boundary.md: the external-link policy a label uses is the panel's existing one; no new authority or identity is introduced.
- openspec/adr/0064-rich-markdown-editing-is-a-file-viewer-view-over-the-panels-own-session.md: the task surface is a view over the panel's own session; link handling belongs to the view.
- openspec/adr/0137-the-workspace-admits-terminay-com-as-its-only-hosted-content-origin.md: the only hosted origin the workspace admits is unchanged; a task label opens an external link through the host action, never in the workspace.
- openspec/adr/0160-a-file-outside-the-project-is-read-through-a-terminal-scoped-single-file-grant.md: a grant tab disables local links; the shared handler keeps that behaviour for the preview and a label resolves no local link at all.
- openspec/adr/0197-an-mdx-preview-reaches-outside-terminay-only-on-a-gesture-made-in-it.md: the credential-free `http:`/`https:` check the shared handler applies is the same one the HTML and MDX preview links use.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change. The task label reuses the Markdown preview's already-recorded link governance (issue #778) under the existing ADR-0011 boundary.

## Notes

The change brings a rendered task label to the same rule as the File Viewer Markdown preview and shares its click handler, so the two surfaces cannot drift. No in-force ADR is revisited or superseded.
