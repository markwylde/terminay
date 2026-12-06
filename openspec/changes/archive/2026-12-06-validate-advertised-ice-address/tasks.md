## 1. Reproduce

- [x] 1.1 Add the CLI regression test `an unspecified or malformed IPv6 advertised address is refused` to `apps/terminay-cli/test/args.test.mjs`, asserting `daemon install` and `daemon upgrade` refuse `[::]:51000`, `[0:0:0:0:0:0:0:0]:51000`, `[1:2:3:4:5:6:7:8:9]:51000`, `[fe80:::1]:51000`, `[12345::1]:51000`, and `0.0.0.0:51000`. Verified by building the package and running the test on unchanged code, where it fails with `Missing expected exception (UsageError)`.
- [x] 1.2 Add the server regression test `an unspecified or malformed IPv6 advertised address is refused` to `apps/terminay-server/test/cli-options.test.mjs`, asserting the same values are refused from both `--advertise-address` and `TERMINAY_WEBRTC_ADVERTISE_ADDRESS`. Verified by running it on unchanged code, where it fails with `Missing expected exception: [::]:51000`.

## 2. Validate the advertised host

- [x] 2.1 In `apps/terminay-cli/src/args.ts`, extract `isUnspecifiedHost(host)` from the predicate `parsePublicHost` uses and call it from both `parsePublicHost` and `parseAdvertiseAddress`; in `parseAdvertiseAddress`, require `isIP(host) === 6` for the bracketed form and refuse the unspecified host, keeping the plain branch's octet check. Verified by `node --test --test-force-exit --test-timeout=120000 apps/terminay-cli/test/args.test.mjs` passing, including the loopback, hostname, valid-IPv6, and public-host tests.
- [x] 2.2 In `apps/terminay-server/src/cliOptions.ts`, require `isIP(host) === 6` for the bracketed form in `parseAdvertiseAddress` and refuse the unspecified host. Verified by `node --test --test-force-exit --test-timeout=120000 apps/terminay-server/test/cli-options.test.mjs` passing, including the existing `[::1]:51000` acceptance and valid-IPv6/public-host tests.

## 3. Verify

- [x] 3.1 Build with turbo and run both suites bounded: `npx turbo run build --filter=terminay` and `npx turbo run build --filter=@terminay/server...`, then `node --test --test-force-exit --test-timeout=120000 apps/terminay-cli/test/*.test.mjs apps/terminay-server/test/cli-options.test.mjs`. Verified by every test passing.
- [x] 3.2 Run `openspec validate validate-advertised-ice-address --type change` and `openspec validate --all`, confirming this change is valid and that the only `--all` failures are the pre-existing in-progress changes already failing on `main`.
- [x] 3.3 Review `docs/operations/standalone-server.md` for the flag; the examples already use a routable address, so no change is required. Verified by reading the advertised-address and container sections.
- [x] 3.4 Commit on `issue-784-advertise-ipv6`, push to `origin`, and open the pull request with `tea`, including the reproduction before/after under "Reproduction" and `Closes #784`. Verified by the PR URL and by reading every commit status on its head SHA back as `success` or `skipped`.
- [x] 3.5 Archive the OpenSpec change in a separate pull request on branch `issue-784-archive-validate-advertised-ice-address` only after this PR is merged, and remove the worktree. Verified by the archive PR URL and the folded main specs.
