## 1. Reproduce

- [x] 1.1 Failing test of the real client over the real catalog with 302 items (`node --test`)
- [x] 1.2 Failing E2E for the Explorer and Folder tab with 302 and 5,002 items (`npm run test:e2e`)

## 2. Implement

- [x] 2.1 `total` on the server catalog page and the client validator; verified by the client-over-catalog test
- [x] 2.2 `listFolder` reads every page up to the limit, with `singlePage` for the directory probe; verified by tests of the limit, exact limit, missing total, failed page and a framed transport
- [x] 2.3 Explorer note; verified by E2E
- [x] 2.4 Folder tab note, subfolder note, header count and bounded folder sizing; verified by unit tests and E2E
- [x] 2.5 Sync the requirements into the main spec and tag their tests with `@covers`

## 3. Verify

- [x] 3.1 Unit tests, typecheck, lint, `check:ui`, spec coverage, `openspec validate --all`
- [x] 3.2 E2E and before/after screenshots, light and dark
