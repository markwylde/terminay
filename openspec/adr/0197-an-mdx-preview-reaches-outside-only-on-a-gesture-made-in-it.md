# ADR-0197: An MDX preview reaches outside Terminay only on a gesture made in it

Status: accepted
Date: 2026-12-11

## Context

File previews that run project-supplied script run in sandboxed, opaque-origin frames with no authority (ADR-0038, ADR-0042). The HTML file preview sits inside the ADR-0038 proxy, which checks user activation inside the view before passing a link request on. The MDX preview keeps its own host: a sandboxed iframe mounted directly in the workspace document, with no trusted proxy.

The MDX guest asks the workspace, by `postMessage`, to open web links in the system browser and to fetch and save downloads. The workspace accepted any such message with an `http:` or `https:` URL, so a previewed `.mdx` could open pages in a loop and make the workspace fetch any URL with Terminay's cookies (#1016). The workspace document's own user activation does not help on its own: any click or key press anywhere in Terminay sets it.

## Decision

1. **The workspace acts on an MDX preview's external-link or download request only when the user's latest gesture was in that preview**: the workspace document has live user activation, the preview's iframe has focus, and the workspace document itself has received no trusted activating input in the last 5 seconds. Activation from a child frame reaches the workspace without its events, so this identifies a gesture in the frame.
2. **The URL must be a credential-free `http:` or `https:` URL of at most 4096 characters, and at most one request a second per preview is honoured**, links and downloads counted together. This is the same function the HTML preview's links use.
3. **A download the workspace fetches on a preview's behalf is anonymous**: no cookies, no HTTP authentication, no referrer.
4. Refused requests are dropped without a diagnostic.

App views and bot banners keep their own checks (ADR-0038, ADR-0180); this decision does not change them.

## Consequences

- A hostile document cannot open browser tabs or start downloads unless the person is interacting with it, and then only one a second.
- A click on a preview link within 5 seconds of typing elsewhere in Terminay is refused and must be repeated.
- A download that requires the person's login to the remote site fails in the preview; they must download it in their browser.
- Moving the MDX preview into the ADR-0038 proxy would let it use the proxy's in-frame check instead; that would be a new decision.
