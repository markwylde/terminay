## 1. Reproduce

- [x] 1.1 Add server preview and review rendering tests and an E2E assertion tagged `@covers extension-platform: An install review states what the package asks for`; verify they fail on unchanged code for the reasons in issue #1489.

## 2. Server and client

- [x] 2.1 Send `audit: null` when no audit exists and keep it `null` in the client parser; verify with the server preview and client-core tests.
- [x] 2.2 Carry declared dependencies from npm and uploaded manifests into the preview, bounded to 512 entries of 256 characters; verify with server tests for both sources and the overflow entry.

- [x] 2.3 Sync the delta into `openspec/specs/extension-platform/spec.md`; verify with `node scripts/spec-coverage.mjs` and `openspec validate --all`.

## 3. Review UI

- [x] 3.1 Show Permissions, Dependencies, the trusted-code warning, and "Not checked" in the existing review rows; verify with the rendering test, `npm run check:ui`, lint and typecheck.
- [ ] 3.2 Verify the uploaded-package review in the desktop app with `npm run test:e2e` and capture light and dark screenshots.
