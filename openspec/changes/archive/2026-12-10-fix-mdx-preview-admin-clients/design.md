## Context

`ServerMdxRuntimeAdapter.project()` requires `claims.projectId === payload.projectId`. Production compositions (`apps/terminay-server/src/cli.ts`, `electron/serverTerminalAuthority.ts`, the hosted pairing host) authenticate clients with `authScope: 'admin'` and no `claims`, so every `mdx.compile` is refused with `path_escape` (mapped to `forbidden` on the wire). `LiveMdxPreview` catches the failure and keeps an empty iframe. The existing protocol test always set a claim, and the e2e only checked that an iframe was visible, so neither saw it.

The file, catalog, content and Git adapters (`fileService/adapter.ts`, `catalogAdapter.ts`, `contentAdapter.ts`, `gitAdapter.ts`) scope an unclaimed connection by `admin` scope: `claimed === undefined ? scope !== 'admin' : claimed !== projectId`. `documentationCatalogAdapter.ts`, `observationAdapter.ts` and `workspaceProtocol.ts` instead reject only a present claim that differs.

With authorization fixed, the Desktop e2e showed a second failure. `PreviewController` turned the bundle into a host-origin blob URL and the guest loaded it with `script.src`. The Desktop renderer is served from `file://`, so the URL is `blob:file:///…`, and Chromium refuses it in the opaque `allow-scripts` frame ("Not allowed to load local resource").

## Goals / Non-Goals

**Goals:**
- An unclaimed `admin` client can compile, read resources from, and dispose MDX runtimes.
- A present claim that names another project is still rejected, an unclaimed non-admin client is still rejected, and a malformed claim fails closed.
- Tests drive the adapter the way production composes it: at the adapter, on a started standalone server (ADR-0192), and in the Desktop e2e, which proves rendered content.

**Non-Goals:**
- Surfacing compile failures as diagnostics in `LiveMdxPreview`. A project without React still shows an empty preview; that is a separate defect.
- Imported project resources (images, styles) are still host-minted blob URLs, and may hit the same `file://` refusal on Desktop. That needs its own change.
- Aligning the documentation catalog and observation adapters with the stricter rule.
- Changing how hosts compose claims or scopes, or defence-in-depth `grantId` refusal inside the adapter (the composition already refuses terminal path grants for MDX operations).

## Decisions

- **Use the Git adapter's rule** (claim present: it must equal the project; claim absent: scope must be `admin`). The decision sits on the project/terminal-session security boundary. The claim stays the boundary for project-scoped connections, and `admin` is the whole-server authority the hosts already grant. Alternative: reject only a differing claim, as `workspaceProtocol.ts` does. That would let an unclaimed `read`/`write` connection reach any project through the payload, which the spec forbids, so it is rejected.
- **Only a plainly unclaimed connection is unclaimed.** The connection is treated as claimed to no project when its claims carry a non-string `projectId`, when they are not an object at all, or when they carry any other scoping claim: the session, capability, MCP, chat and bot keys that `assertBotAuthority` treats as confining. Only absent, null or empty claims count as unclaimed. Alternative: reuse the lenient `claimsProject()` helper as written. It returns `undefined` for all of these, which would widen a confined admin connection to every project, so it is rejected.
- **The live preview owns cleanup on failure.** With compiles now succeeding, `LiveMdxPreview`'s resource loop and client-side timeout become reachable. A failure part-way through used to leave the server runtime and earlier object URLs alive. A new `loadLivePreview` helper revokes those URLs, disposes the runtime, and disposes a compile that finishes after the client timed out. Alternative: patch the effect in place. That would leave the paths without unit tests, so it is rejected.
- **Guest-inlined JSON is script-safe.** The runtime id, the bundle and the stored preview values are all inlined with `<` and the line separators escaped. A stored value can therefore not close the guest script before its navigation and popup guards install.
- **Runtime ownership checks stay unchanged.** `owner()` still binds a runtime id to the client and project that compiled it, so one admin client cannot reach another's runtime. Alternative: scope ownership by connection. That gives no gain over the existing client binding.
- **The guest mints the bundle's blob URL.** The bundle text is inlined in the guest document as a JSON string, with `<` escaped so it cannot close the script element. The guest wraps it in its own `Blob` and loads `URL.createObjectURL` under its opaque origin, which the existing `script-src blob:` policy already allows. This sits on the preview sandbox boundary. The sandbox, CSP and `allow-scripts`-only frame are unchanged, and no host authority reaches the guest. Alternative: register a privileged scheme or loosen the sandbox with `allow-same-origin`. Either weakens isolation, which the preview-origin requirement forbids, so both are rejected. Alternative: inline the bundle as the script's text. That loses the existing `onerror` "bundle failed to load" diagnostic, so it is rejected.
- **Desktop e2e seeds a minimal DOM-mounting React stub.** The compiler bootstraps with the project's `react` and `react-dom/client`, and the previous stub's `render()` was a no-op. A tiny stub that turns `jsx` nodes into DOM lets the test assert the `h1` text inside the preview frame. Alternative: seed a real React build. React ships CommonJS, which the bounded compiler does not load, so it is rejected.

## Risks / Trade-offs

- [Admin clients gain MDX access to every hosted project] → This is already true for file, Git and workspace operations, so MDX is brought in line, not widened beyond them.
- [Large bundles inflate `srcdoc`] → Compiled output is already bounded by the compiler's output-byte limit, and the guest document is built once per runtime.
- [Stub React differs from real React] → The test asserts that the compiled MDX reaches the frame and mounts; compiler tests cover the compiled output.
- [E2E does not exercise `mdx.resource` for imported assets] → The adapter and standalone tests cover `mdx.resource` for an unclaimed admin client.
