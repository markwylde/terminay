## 1. Reproduce (on unchanged code)

- [x] 1.1 Add `packages/server-core/test/mdx-runtime-admin-client.test.mjs` driving the adapter with an `admin` client and no `claims`. Verify: after `npx turbo run build --filter=@terminay/server-core...`, `timeout 300 node --test --test-force-exit --test-timeout=120000 test/mdx-runtime-admin-client.test.mjs` fails with `FileServiceError` `path_escape`.
- [x] 1.2 Add `apps/terminay-server/test/standalone-mdx-runtime.test.mjs` that calls `mdx.compile`, `mdx.resource` and `mdx.dispose` on a started standalone server (ADR-0192). Verify: after building `@terminay/server` and `build:postcompile`, the bounded `node --test` run fails with `forbidden` on compile.
- [x] 1.3 Tighten `e2e/mdx-browser-runtime.spec.ts` to seed a DOM-mounting React stub and assert the MDX heading renders inside the preview frame. Verify: `timeout 2400 npm run test:e2e -- e2e/mdx-browser-runtime.spec.ts` fails because the heading is not found.

## 2. Fix

- [x] 2.1 In `packages/server-core/src/mdxRuntime/adapter.ts`, reject when a claim is present and differs (or is malformed), or when no claim is present and scope is not `admin`. Verify: the 1.1 and 1.2 tests pass after rebuilding.
- [x] 2.2 Extend 1.1 with rejections for a differing claim (read, write, admin) on compile, resource and dispose; an unclaimed `none`/`read`/`write` client; a claimed `none` client; a malformed claim; an unhosted project; and one admin client using another's runtime. Verify: the bounded `node --test` run passes, and the existing `mdx-runtime-protocol.test.mjs` still passes.

- [x] 2.3 In `previewGuest.ts`/`PreviewController.ts`, inline the bundle text and have the guest mint its own blob URL, so a `file://` Desktop host can load it. Verify: `node --test --test-force-exit --test-timeout=120000 --experimental-strip-types src/components/mdx-preview/*.test.ts` passes, including a test that the bundle round-trips and cannot close the script element.
- [x] 2.4 Treat non-object claims and admin connections confined by any other scoping claim as claimed to no project. Verify: the adapter tests cover session, capability, MCP, chat, bot and non-object claims.
- [x] 2.5 Move compile-and-load into `loadLivePreview` so a failed resource or a client-side timeout revokes object URLs and disposes the runtime; escape every value inlined into the guest; run the `mdx-preview` unit tests in `npm run smoke`. Verify: the `src/components/mdx-preview/*.test.ts` run passes.

## 3. Verify

- [x] 3.1 Run `npm run lint`, `npm run typecheck:workspaces`, `npx tsc -p tsconfig.json --noEmit`, and the bounded server-core and terminay-server test suites. Verify: all pass.
- [x] 3.2 Run `timeout 2400 npm run test:e2e -- e2e/mdx-browser-runtime.spec.ts`. Verify: it passes, and the attached `mdx-preview-rendered` screenshot shows the rendered heading.
- [x] 3.3 Run `openspec validate fix-mdx-preview-admin-clients`. Verify: it passes. Also run `openspec validate --all` and verify this change is not among its failures; 18 changes already on `main` fail it.
