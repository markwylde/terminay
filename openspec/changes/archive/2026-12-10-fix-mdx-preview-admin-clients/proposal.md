## Why

Opening an `.mdx` file whose project provides React and choosing Preview shows an empty frame for every real client, so MDX preview does not work at all (issue #1023). The MDX runtime adapter refuses every operation unless the connection carries a project claim equal to the payload's project. Desktop, the standalone server and hosted pairing all authenticate clients as `admin` with no project claim, so `mdx.compile` always fails with `path_escape`, and the preview swallows the error.

## What Changes

- The MDX runtime authorizes a request the same way the file, content, catalog and Git adapters do. A connection with a project claim reaches only that project, at `read` scope or above. A connection without a claim needs `admin` scope, which reaches every project the server hosts.
- A claim that names another project stays rejected at any scope, an unclaimed connection below `admin` stays rejected, and a malformed claim is treated as a claim that matches nothing.
- The preview frame mints its own blob URL for the compiled bundle. Today the host mints it, and on Desktop, whose renderer is served from `file://`, that URL is `blob:file:`. The opaque sandbox refuses it as a local resource, so Desktop rendered nothing even once compilation succeeded.
- The MDX preview end-to-end test fails unless the compiled document actually renders inside the preview frame.
- A started standalone server is shown to compile, stream and dispose an MDX runtime for its paired client.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `mdx-browser-runtime`: "Authenticated project scope for runtime operations" states how project-claimed, unclaimed `admin` and unclaimed lower-scope connections are scoped.

## Impact

- `packages/server-core/src/mdxRuntime/adapter.ts` (authorization in `project()`).
- `packages/server-core/test/`, `apps/terminay-server/test/` (new tests).
- `src/components/mdx-preview/previewGuest.ts`, `PreviewController.ts` (bundle handoff to the guest).
- `e2e/mdx-browser-runtime.spec.ts` (asserts rendered content).
- No protocol or visible UI change. Silent compile failures in `LiveMdxPreview` (for example a project without React) and host-minted blob URLs for imported project resources are unchanged and out of scope.
