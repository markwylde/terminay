# ADR-0197: An MDX preview reaches outside Terminay only on a gesture made in it

Status: accepted
Date: 2026-12-11

## Context

File previews that run project-supplied script run in sandboxed, opaque-origin frames with no authority (ADR-0038, ADR-0042). The HTML file preview sits inside the ADR-0038 proxy, which checks user activation inside the view before passing a link request on. The MDX preview keeps its own host: a sandboxed iframe mounted directly in the workspace document, with no trusted proxy.

The MDX guest asks the workspace, by `postMessage`, to open web links in the system browser and to fetch and save downloads. The workspace accepted any such message with an `http:` or `https:` URL, so a previewed `.mdx` could open pages in a loop and make the workspace fetch any URL with Terminay's cookies (#1016). The workspace document's own user activation does not help on its own: any click or key press anywhere in Terminay sets it.

## Decision

1. **The workspace acts on an MDX preview's external-link or download request only when the user's latest gesture was in that preview**: the workspace document has live user activation, the preview's iframe has focus, and the workspace document itself has received no trusted activating input in the last 6 seconds (activation's 5-second life plus a margin, on a monotonic clock). Activation from a child frame reaches the workspace without its events, so this identifies a gesture in the frame.
2. **Focus the page took by itself is taken back**: focus entering the frame without the pointer over it or a recent workspace key press is removed, so keys meant for the workspace cannot become a gesture in the preview.
3. **The URL must be a credential-free `http:` or `https:` URL of at most 4096 characters**, checked by the same function the HTML preview's links use.
4. **One gesture, one action**: after honouring a link or download, the workspace drops the preview's next one for 6 seconds, so a single click cannot be spent repeatedly while its activation lasts.
5. **A download the workspace fetches on a preview's behalf is anonymous**: no cookies, no HTTP authentication, no referrer.
6. Refused requests are dropped without a diagnostic.

App views and bot banners keep their own checks (ADR-0038, ADR-0180); this decision does not change them.

## Consequences

- A hostile document cannot open browser tabs or start downloads unless the person is interacting with it, and then only one per gesture.
- A second link clicked within 6 seconds of the first is refused.
- A click on a preview link within 6 seconds of typing elsewhere in Terminay is refused and must be repeated.
- A download that requires the person's login to the remote site fails in the preview; they must download it in their browser.
- Moving the MDX preview into the ADR-0038 proxy would let it use the proxy's in-frame check instead; that would be a new decision.
