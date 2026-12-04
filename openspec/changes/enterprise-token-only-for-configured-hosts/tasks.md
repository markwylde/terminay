## 1. Reproduce

- [x] 1.1 Add `extensions/github/test/enterprise-token.test.mjs`: a runtime test with the real probe and token store showing `GH_ENTERPRISE_TOKEN` reaching `https://evil.example/api/graphql`, and store tests for `GH_HOST` (case, port, invalid values, `github.com`), `hosts.yml` hosts, and an unreadable `hosts.yml`. Verified: it fails on unchanged `main` with the token in the request to `evil.example`.

## 2. Limit the enterprise token to configured hosts

- [x] 2.1 In `extensions/github/src/ghConfig.ts`, make `environmentToken` take the hosts the enterprise token may go to and return the enterprise token only for those hosts (compared by lowercased `host[:port]`). Verified: the store test in 1.1 passes.
- [x] 2.2 In `createCliTokenStore`, build that host set from a trimmed, validated, non-`github.com` `GH_HOST` and the `hosts.yml` hosts, and add the `GH_HOST` origin to `origins()` when an enterprise token is set. Verified: the runtime test in 1.1 passes and a new `origins()` assertion passes.
- [x] 2.3 Update existing `environmentToken` tests in `extensions/github/test/parsing.test.mjs` for the new signature. Verified: `npm test -w terminay-github` passes.

## 3. Documentation

- [x] 3.1 Update `extensions/github/README.md`'s Credentials section to say the enterprise token goes only to `GH_HOST` and hosts in `hosts.yml`. Verified by reading the section.
- [x] 3.2 Add ADR-0165 to the index in `openspec/adr/README.md`. Verified: the row links to the file.

## 4. Check

- [x] 4.1 `npm run lint`, `npm run typecheck`, and the GitHub extension's tests pass. Verified by their exit status.
- [x] 4.2 `openspec validate --all` passes. Verified by its exit status.
