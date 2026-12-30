## Context

The file viewer Preview and the Document live preview both resolve compiled asset placeholders to renderer-owned object URLs. The opaque sandbox cannot load those URLs when Desktop is served from a file origin. The compiled script already creates its object URL inside the sandbox.

## Goals

Make the compiler's authorized binary imports usable from both preview entry points and preserve the existing HTML sandbox, CSP and server-side read authority.

## Decisions

- Reuse the shared loader for both entry points. Carry the compiler's opaque IDs and MIME types with the bytes obtained through the existing bounded resource reads. The preview component receives a compiled bundle and typed in-memory blobs.
- Hand the blobs to the preview bootstrap over a one-time message port before executing the bundle. Authenticate the initial window message using the active iframe, runtime ID and per-attachment token before taking its single port. Consume the token before delivery. The response carries immutable blobs with the compiler MIME type, so reloads can share the same bytes without transferring ownership of a buffer. The host sends the complete preloaded set over that port and closes it. The guest may request no additional data. Passing blobs avoids encoding the binary assets into the HTML or expanding resource reads through the message bridge.
- Replace compiler placeholders within the guest. Images and media use object URLs created in the guest, which remain usable for the lifetime of that iframe document. Fonts use data URLs because the existing font policy permits that scheme. Use the compiler’s reserved asset placeholders in the JavaScript bundle. Stylesheets remain compiler-inlined, and CSS-relative URL resolution is outside this change. The compiler determines the supported asset MIME types. Read font blobs with the browser’s data URL encoder so large fonts avoid string conversion through argument spreading.
- Retain the bundle's existing URL revocation on load and error. Keep the asset URLs alive for subsequent uses such as lazy images and media seeking. The browser frees guest-owned URLs when the guest document is destroyed.

## Risks and mitigations

A late request can arrive during preview replacement. Match the iframe, runtime and per-attachment token, and discard the pending handoff during teardown. Preserve the readiness timeout while waiting for the first handoff. Continue to dispose of the server runtime if reading an asset fails or an abandoned compile completes.

## Rollout

This change ships with the normal Desktop and web renderer bundles. No persisted data changes are needed.
