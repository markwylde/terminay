## 1. Reproduction

- [x] 1.1 Add `the detail formats the issue body as Markdown and shows its attached images` to `scripts/forge-ui.test.mjs` and show it fails on unchanged code (verified: raw `## Steps` and escaped `&lt;img` in the Description card)

## 2. Extension API

- [x] 2.1 Add optional `image(reference, url, signal)` and `ForgeImage` (`{ mediaType, bytes }`) to `ForgeSourceRuntime` in `packages/extension-api/src/forge.ts` (verified: `npm run typecheck`)
- [x] 2.2 Add `validateForgeImageRequest` (HTTPS, credential-free, same origin) and `validateForgeImage` (PNG/JPEG/GIF/WebP with matching signature, ≤ 4 MiB) with a test per rejection (verified: extension-api tests pass)
- [x] 2.3 Add `forgeRepositoryUrl`, `resolveForgeUrl` and `forgeReferencedUrls` (src attributes, Markdown link/image targets and definitions, entities decoded) with tests for Gitea `attachments/…`, absolute, off-origin and code-free cases (verified: extension-api tests pass)

## 3. Host and service

- [x] 3.1 Add `forge.source.image` to `HOST_FRAME_KINDS` (`server-core/src/extensions/protocol.ts`) and `FORGE_FRAMES`, with its own branch in `ForgeSourceChild.receive()`: memoize one `image()` call per source and URL for 30 s (at most four), validate, and answer `{ mediaType, total, data }` pieces of at most 128 KiB; refuse registration of a non-function `image` (verified: server-core test)
- [x] 3.2 Add `ExtensionHost.forgeSourceImage` that validates the request, loops over pieces, and validates the reassembled image (verified: server-core test with a 2 MiB PNG crossing in pieces, and an SVG rejected)
- [x] 3.3 Add `ForgeService.image`: read scope, project-claim check, URL validation, then the item's detail through the detail cache and refusal of a URL not in `forgeReferencedUrls`, before the host is asked; and the `forge.image` query in `ServerForgeAdapter` (verified: service tests for off-origin URL, unreferenced URL, and project-bound refusal, each asking no source)
- [x] 3.4 Add `ForgeClient.image()` in `packages/client-core` reading the binary query body and returning `{ mediaType, bytes }` (verified: typecheck; adapter test checks the bytes travel as the body)

## 4. Built-in sources

- [x] 4.1 Implement `image()` in `extensions/gitea` with the account token, only for `/<owner>/<name>/attachments/` and `/attachments/`, a bounded read, and a media type check (verified: `extensions/gitea/test/forge.test.mjs` cases for an attachment and a refused `raw/` path)
- [x] 4.2 Implement `image()` in `extensions/github` with the account token, only for `/user-attachments/assets/` and `/<owner>/<name>/assets/` (verified: github extension test case)

## 5. Renderer

- [x] 5.1 Add `src/forge/forgeMarkdown.ts`: markdown-it with `html: true` whose `html_block`/`html_inline` renderers drop comments and non-`img` tags, render `<img>` (integer `width`/`height` only), and re-render block text as Markdown; `image` and `link_open`/`link_close` resolve against the repository and drop non-HTTPS links; plus a function listing the forge images to load (verified: `src/forge/forgeMarkdown.test.ts` for script, comment, `javascript:` link, relative link, wrapped image, Markdown after an image line, off-origin image, bad width)
- [x] 5.2 Render the body and comments with it in `ForgeDetailPane`, accept an `images` map, load forge images one at a time through `environment.actions.loadImage` into object URLs, revoke them on unmount or body change, and show loading and unavailable states (verified: reproduction test 1.1 passes; existing detail test updated for the new script behaviour)
- [x] 5.3 Add `loadImage(sourceId, reference, url, signal)` to `ForgeActions`, built in `src/App.tsx` beside the other forge actions from `ForgeClient.image()`, with a refusing stub in `NO_FORGE_ENVIRONMENT` and the `scripts/forge-ui.test.mjs` fixtures (verified: typecheck and forge UI tests)
- [x] 5.4 Style Markdown in `.forge-body` with design-system tokens after reading the `terminay-ui` skill; images scale to the pane width (verified: screenshots)

## 6. Verification

- [x] 6.1 E2E through `npm run test:e2e`, using a fake forge extension installed through Settings › Extensions as `e2e/forge-account-filter.spec.ts` does: an issue whose body is Markdown with a Gitea-style `<img src="attachments/…">` shows formatted text and the loaded image; capture screenshots with a fixture over 256 KiB so it crosses the host in pieces and exceeds a protocol header (verified: E2E passes, screenshots attached to the PR)
- [x] 6.2 `openspec validate --all` passes for this change (verified: command output; the 15 failures listed are in other changes and unchanged from main)
