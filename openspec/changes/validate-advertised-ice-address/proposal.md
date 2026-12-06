## Why

An operator can configure `--advertise-address [::]:51000` and the server offers
the unspecified address as an ICE candidate, so pairing never completes: the
browser has no peer to send connectivity checks to. The failure arrives minutes
later, with no diagnosis, after the value has been written and the server
started.

Both parsers of the flag accept it. In the daemon CLI
(`apps/terminay-cli/src/args.ts`) the bracketed IPv6 form matches only the
character class `[0-9A-Fa-f:.]+` and never asks whether the text is an address,
so `[::]`, `[0:0:0:0:0:0:0:0]`, nine-group strings such as
`[1:2:3:4:5:6:7:8:9]`, and over-long groups such as `[12345::1]` all pass; the
plain branch accepts `0.0.0.0:51000`. The server reads the same value from
`--advertise-address` and `TERMINAY_WEBRTC_ADVERTISE_ADDRESS` through its own
copy of the parser (`apps/terminay-server/src/cliOptions.ts`), which uses the
same character class and a weaker `host.includes(':')` check, so a container or
standalone server accepts the bad value even when the CLI or an environment file
supplies it directly. The two are close enough together at parse time to refuse
the value while the operator can still see it (#784).

## What Changes

- Both parsers validate the bracketed host with `net.isIP` and refuse a value
  whose host is not a literal address, instead of matching a character class.
- Both parsers refuse the unspecified address — `0.0.0.0` and the all-zero IPv6
  address in every spelling, including `::` and the IPv4-mapped
  `::ffff:0.0.0.0` — before anything is written or started.
- The plain IPv4 branch keeps its octet-range check, so every IPv4 literal the
  CLI accepted today is still accepted and its refusal message is unchanged.
- The existing loopback refusal (CLI) and hostname refusal (both) are unchanged.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `daemon-cli`: the advertised ICE address flag validates its host with
  `net.isIP` and refuses the unspecified address, alongside the existing
  loopback refusal.
- `remote-access`: the administrator-supplied advertised ICE address is
  refused when it is not a literal address or is the unspecified address,
  alongside the existing startup refusal.

## Impact

- `apps/terminay-cli/src/args.ts`: `parseAdvertiseAddress`, and the unspecified
  check it shares with `parsePublicHost`.
- `apps/terminay-cli/test/args.test.mjs`: the regression test that reproduces
  the bug and keeps covering it.
- `apps/terminay-server/src/cliOptions.ts`: `parseAdvertiseAddress`.
- `apps/terminay-server/test/cli-options.test.mjs`: a server-side regression
  test over both the flag and the environment variable.
- `docs/operations/standalone-server.md`: checked; its examples already use a
  routable address, so no change is required.
- No protocol, API, or UI change for any value either parser already accepted
  correctly.
