# ADR-0201: Message attachments preview through the file viewer's sandboxed Preview, from in-memory bytes

Status: accepted
Date: 2026-12-13

## Context

Chat showed every attachment that was not an image, video or audio as a chip that could only be saved, and never rendered it. People receive HTML pages, PDFs, Markdown notes and SVGs from bots and want to look at them without a Save As round trip. The file viewer already renders Markdown, images, PDF and HTML with no Terminay authority. HTML runs in the app-view sandbox proxy with no network (ADR-0038, ADR-0042). The server sniffs attachment types from magic bytes only, so text formats arrive as `application/octet-stream`. Grant tabs (ADR-0160) read one file on disk through the server's file gateway and cannot carry bytes that exist only as an attachment.

## Decision

1. **An attachment is previewable when the file viewer's Preview supports its kind.** Images take the kind from the server's sniffed type. Any other attachment takes it from its name's extension through the file viewer's extension tables, and the client checks the bytes against that kind (PDF magic, strict UTF-8 for text kinds) before rendering. The server's sniffing is unchanged.
2. **A preview renders from bytes held in the client, in a dedicated read-only Home tab.** The tab reads the attachment through the bot's attachment read and hands text or a `blob:` URL to the file viewer's Preview components. It never goes through a file session, a file gateway or a grant.
3. **An attachment preview reads nothing else.** Relative references resolve to nothing, HTML gets no resource reads, and the HTML frame keeps the project preview's opaque origin and no-network policy.

## Alternatives rejected

- **Teach the server to sniff SVG, HTML and Markdown.** These formats have no magic number, so sniffing would be heuristic, and it would change the type bots and refusals report.
- **Fake a file session or grant for the attachment.** That puts attachment bytes through authority checks written for project paths.
- **Write a temp file and open it in the OS browser.** It writes to disk unasked and leaves the workspace.

## Consequences

- A new previewable kind in the file viewer becomes previewable for attachments once its extension maps and its renderer can take bytes.
- A misnamed attachment can reach a sandboxed renderer. It can only fail to render, never gain authority.
- An HTML attachment that needs network resources renders incomplete in the tab. Opening the saved file in the browser is the way out.
