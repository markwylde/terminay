## Context

The MDX preview runs project-supplied script in a sandboxed, opaque-origin iframe (`allow-scripts`) mounted directly in the workspace document; ADR-0038 notes that the MDX preview keeps its own host rather than the app-view proxy. Its guest script turns link clicks into `postMessage` calls: `open-external` for a web link, `download` for a link with a `download` attribute. `PreviewController.handleMessage` accepted any such message from the frame whose URL matched `^https?:`; `LiveMdxPreview` and `DocumentationEditor` then called `openExternalUrl` or fetched the URL with `credentials: 'include'` and offered to save it. Nothing tied the message to a click.

The HTML file preview solved the same problem in two layers: its workspace-shipped proxy asks its own `navigator.userActivation`, which only input inside that preview sets, and the workspace then runs `previewLinkToOpen`: 4096-character limit, `http`/`https` only, no user name or password, one link a second.

The MDX frame has no trusted proxy. The workspace document's own `navigator.userActivation.isActive` is set by any click or key press anywhere in Terminay, including the click that opened the file and typing in the Documentation editor beside the preview, so on its own it does not show a gesture in the preview.

## Goals / Non-Goals

**Goals:**

- An MDX preview cannot open a URL or start a download unless the user's latest gesture was in that preview.
- One shared URL check for both previews; one shared download fetch for both MDX hosts.
- A host-made download request carries no ambient Terminay credentials.

**Non-Goals:**

- Gating `open-document`: it opens a project document inside Terminay after server revalidation and does not leave Terminay.
- Moving the MDX preview into the ADR-0038 proxy.
- Restricting the preview's own in-frame network requests, which the runtime contract allows.
- Changing the HTML preview, app views or bot banners, which keep their own checks.

## Decisions

1. **Share the URL check.** `htmlPreviewLinks.ts` gains `previewExternalUrl(raw, state, context)` with the length, activation, scheme, credential and interval checks; `previewLinkToOpen` keeps its JSON-RPC envelope parsing and delegates to it. *Alternative:* a copy in `previewMessages.ts`; rejected because the copies would drift, which is how this bug arose.
2. **A gesture counts only if it was in the preview.** `previewGesture.ts` holds a pure rule: the workspace document has live user activation, the focused element is the preview's iframe, and the workspace document itself has seen no trusted activating input (`keydown`, `mousedown`, `pointerdown`, `pointerup`, `touchend`) in the last 6 seconds. Browsers propagate activation from a child frame to its ancestors without delivering the event to them, and they expire transient activation after 5 seconds, so live activation with no workspace input for 5 seconds plus a 1-second margin means the activation came from a child frame, and focus says which. Times come from `performance.now()`, which is monotonic like activation expiry; the wall clock can jump. `MdxPreview` records the time of the workspace's last such input with capture-phase window listeners. *Alternatives:* reading `navigator.userActivation.isActive` alone (accepts any click in Terminay); trusting a "user clicked" flag from the guest (the guest is the attacker); moving MDX into the ADR-0038 proxy (right long-term, but replaces the MDX host and its storage, resource and download plumbing; out of scope for this fix).
3. **Gate in the controller.** `PreviewController.handleMessage` runs both checks for `open-external` and `download` before calling `onExternalUrl` or `onMessage`, and forwards the normalised URL. It takes `userActive?: () => boolean` (default: false) and `linkState?: PreviewLinkState`, and uses its existing `now` option. *Alternative:* gating in each React host; rejected because `DocumentationEditor` and `LiveMdxPreview` both mount `MdxPreview` and the bug came from a check living in one place but not the other.
4. **One action per gesture, one budget per preview.** Activation is not used up by our requests, so one click would otherwise allow a request a second for 5 seconds. The MDX host therefore passes a 6-second minimum interval (`minLinkIntervalMs`) to the shared check, which only ever lengthens its 1-second floor. Links and downloads share one `PreviewLinkState`, held in a ref by `MdxPreview` so a controller rebuilt on re-render does not reset it. *Alternatives:* waiting to observe activation go false (the guest decides when we look, so it never would); per-controller state (reset whenever `MdxPreview` rebuilds its controller).
5. **The page may not take the keyboard.** If the guest moved focus into its frame by script, the user's next key press meant for the workspace would land in the frame and count as a gesture there. When focus enters the frame (seen in the workspace as a window `blur` with the frame active), `MdxPreview` keeps it only if the pointer is over the frame (`pointerenter`/`pointerleave` on the iframe element, which the workspace receives) or a workspace key such as Tab was pressed in the last second; otherwise it blurs the frame, as the HTML preview does. A Chromium 158 probe showed a sandboxed frame's `window.focus()` was already refused, so this is defence in depth. *Alternative:* relying on the browser's focus policy alone; rejected because it is not specified and varies by browser.
6. **Anonymous, shared download fetch.** `previewDownload.ts` gains `fetchPreviewDownload`, used by both hosts, with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`, reading the body through a stream reader that cancels once it passes 16 MiB instead of buffering it whole. It refuses an empty body, does not offer a save once cancelled, and only percent-decodes an RFC 5987 `filename*` name, falling back to the plain `filename` or the URL. The fetch runs in Terminay's renderer, not the preview's partition, so `include` lent the preview the app's cookies and HTTP auth for any site. *Alternative:* fetching inside the guest and transferring bytes; rejected for now because the guest's CORS view would break most cross-origin downloads that work today.
7. **Drop silently.** A refused request produces no diagnostic, matching the HTML preview, so a hostile page cannot flood the diagnostics area either. *Alternative:* a diagnostic per refusal; rejected for that reason.

Boundaries crossed: the preview-to-host message boundary (an untrusted frame asking the privileged workspace to act; decisions 1–5 and 7), and the workspace-renderer-to-remote-origin boundary (the host's download request; decision 6). Recorded in ADR-0197.

## Risks / Trade-offs

- [The user types in the editor and clicks a preview link within 6 seconds] → The click is refused; a click a few seconds later works. Accepted as the price of not trusting workspace input.
- [Two links clicked within 6 seconds] → The second is refused. Accepted: one gesture, one action.
- [A failed download in the File Viewer preview] → That host has no status area, so the failure is logged and nothing is written, as before; the Documentation editor shows it.
- [Focus stolen by the guest just after a click in another child frame] → Requires live activation from a different frame and no workspace input; narrow and bounded by the one-a-second limit.
- [Browsers without `navigator.userActivation`] → Treated as no gesture, so links and downloads are refused. Electron and current Chromium, Firefox and Safari provide it.
- [Downloads behind a login stop working] → Accepted; the preview cannot borrow Terminay's credentials.
