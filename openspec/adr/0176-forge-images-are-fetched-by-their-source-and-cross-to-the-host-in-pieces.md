# ADR-0176: Forge images are fetched by their source and cross to the host in pieces

Status: accepted, supersedes ADR-0106 in part
Date: 2026-12-05
Supersedes: ADR-0106 (decision 1, the set of source calls)

## Context

Issue and pull request bodies embed images that live on the forge, such as
Gitea's `attachments/<uuid>` and GitHub's `user-attachments`. On a private
repository they need the same credential as the API. ADR-0106 keeps each
forge's credentials inside its extension, and the renderer must not contact
remote origins. Messages between the extension host and an extension child are
capped at 256 KiB, smaller than a typical screenshot. ADR-0106 fixed a forge
source at four calls (accounts, claim, query, detail); this decision adds a
fifth, optional one.

## Decision

1. A forge source fetches an item's images itself, through an optional
   `image(reference, url, signal)` runtime call, with its own credential, and
   only from the paths its forge serves attachments from. Terminay asks only
   for credential-free HTTPS URLs on the item's origin that the item's body or
   comments refer to. Images elsewhere are links, never loaded.
2. The extension child holds a fetched image briefly and hands it to the host
   in base64 pieces that each fit the message limit; the host reassembles it.
   The message limit is not raised for images.
3. An image is accepted only as PNG, JPEG, GIF or WebP with a matching
   signature and at most 4 MiB, checked in the child, the host and the service.
4. Clients get images through the `forge.image` read query under the same
   authority as `forge.detail`. The server neither caches images nor writes
   them to disk. The renderer shows them through `blob:` URLs.

## Consequences

- Private-repository images display without any token leaving the extension.
- Any future large binary answer from an extension can reuse the piecewise
  pattern instead of raising the message limit.
- A forge source that does not implement `image` shows its images as links.
- Images hosted off the forge's origin, such as older GitHub
  `*.githubusercontent.com` URLs, are not shown inline.
