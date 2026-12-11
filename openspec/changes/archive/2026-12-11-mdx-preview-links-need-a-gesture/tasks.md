## 1. Reproduce

- [x] 1.1 Add `#1016` tests to `src/components/mdx-preview/PreviewController.test.ts` that post `open-external` and `download` messages from the guest repeatedly without user activation, rapidly with activation, and with URL credentials; run them with `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` on unchanged code and record that they fail because every request reaches the host. Make the controller's value imports use `.ts` extensions so the file loads under `node --test`.

## 2. Shared URL check

- [x] 2.1 Split `previewExternalUrl(raw, state, context)` out of `previewLinkToOpen` in `src/components/file-viewer/preview/htmlPreviewLinks.ts`, with `previewLinkToOpen` delegating to it, and add direct tests for it (overlong, bad scheme, malformed, credentials, interval). Verified by `htmlPreviewLinks.test.ts` passing under bounded `node --test`.

## 3. Gesture in the preview

- [x] 3.1 Add `src/components/mdx-preview/previewGesture.ts`: a pure rule (live activation, the frame is focused, no workspace activating input in the last 6 seconds, on `performance.now()`) and a watcher that records the workspace's last trusted `keydown`, `mousedown`, `pointerdown`, `pointerup` and `touchend`. Verified by `previewGesture.test.ts` under bounded `node --test`, including a click elsewhere in Terminay and an unfocused frame.
- [x] 3.2 Add `userActive`, `linkState` and `minLinkIntervalMs` options to `PreviewController` and gate `open-external` and `download` in `handleMessage` through `previewExternalUrl`, forwarding the normalised URL; default `userActive` to false. Verified by the `#1016` tests passing, plus tests that overlong and non-web URLs are dropped, no diagnostic is emitted, and a shared `linkState` keeps the interval across controllers.
- [x] 3.3 In `MdxPreview.tsx`, keep the link state in a ref, pass `userActive` from the watcher for this frame using `performance.now()`, pass a 6-second `minLinkIntervalMs` so one gesture allows one action, and blur the frame when it gains focus with neither the pointer over it nor a workspace key press in the last second (`previewFocusWasInvited`, tested in `previewGesture.test.ts`); verified also by a controller test that a request a second for 6 seconds is honoured once. Verified by typecheck and the E2E MDX runtime suite in CI.

## 4. Anonymous shared download

- [x] 4.1 Add `fetchPreviewDownload` to `src/components/mdx-preview/previewDownload.ts` with `credentials: 'omit'` and `referrerPolicy: 'no-referrer'`, and use it from `LiveMdxPreview.tsx` and `DocumentationEditor.tsx` in place of their copies; `LiveMdxPreview` catches a failed download; the body is read with a 16 MiB streaming cap; empty bodies, cancellation after the fetch and malformed `filename*` names are handled. Verified by `previewDownload.test.ts` cases with an injected `fetch` asserting the request options, that an endless body is cancelled, and the name, empty-body and cancellation cases.

## 5. Records and checks

- [x] 5.1 Add ADR-0197, its `openspec/adr/README.md` row and the `mdx-browser-runtime` spec delta. Verified by `openspec validate mdx-preview-links-need-a-gesture --type change --strict` and `openspec validate --specs`.
- [x] 5.2 `npm run lint`, `npx tsc -p tsconfig.json` and the bounded `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types` runs of the changed test files pass. Verified by their exit status.
