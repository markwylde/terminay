## Context

Two parsers read the advertised ICE address and both accept values that are not
addresses. In the daemon CLI (`apps/terminay-cli/src/args.ts`),
`parseAdvertiseAddress` matches the bracketed IPv6 form with the character class
`[0-9A-Fa-f:.]+` and never asks whether the result is an address; the plain
branch matches four dotted octets and checks each is 0-255 but accepts
`0.0.0.0`. In the server (`apps/terminay-server/src/cliOptions.ts`) the same
character class is used with a weaker `host.includes(':')` test, so a container
or standalone server accepts the bad value from `--advertise-address` or
`TERMINAY_WEBRTC_ADVERTISE_ADDRESS` even when the CLI did not supply it.

`parsePublicHost` in the CLI validates with `isIP` and refuses the unspecified
address. The advertised address is the same kind of input, and the server is the
consumer that actually offers the candidate, so both parsers must refuse it.

The relevant in-force decision is ADR-0034: an advertised address is a routing
hint, never a trust input. A hint that names no peer is simply unusable, so
refusing it crosses no authority boundary.

## Goals / Non-Goals

**Goals:**
- Refuse any advertised address whose host is not an IPv4 or IPv6 literal, in
  both the CLI and the server, from the flag and the environment variable.
- Refuse the unspecified address (`0.0.0.0`, and all-zero IPv6 including `::`,
  `::0.0.0.0`, and the IPv4-mapped `::ffff:0.0.0.0`).
- Keep every value the CLI or server already accepted correctly accepted, and
  every existing refusal's wording intact.

**Non-Goals:**
- Changing what the server does with a valid advertised candidate, or how ICE
  is gathered.
- Accepting a hostname, a zone scoped address, or any new input form.
- Re-checking an address already recorded by an earlier install. The CLI's
  `upgrade` keeps the recorded value by spec; see Risks.

## Decisions

**Validate with `isIP`, not an extended regex.** `node:net`'s `isIP` is already
imported in both parsers and is the definition of a valid address Node itself
uses, including every IPv6 spelling and IPv4-mapped forms. A hand-written IPv6
regex would be the same class of bug this change removes, in a new place.
Alternative considered: tighten the character class. Rejected — it still does
not decide whether a string is an address.

**Keep the plain IPv4 branch's octet check in both parsers.** `isIP` rejects
leading zeros that the octet check accepts today, so running it on the plain
branch would refuse values the CLI and server accept now. The octet check
already rejects out-of-range octets, and the unspecified check covers
`0.0.0.0`; the bracketed branch (the one the character class broke) is the only
one that gains `isIP`. Alternative considered: validate every IPv4 literal with
`isIP` too. Rejected because it changes the accepted set beyond the reported
bug and changes the IPv4 refusal message.

**One definition of the unspecified address, spelled out.** Extract
`isUnspecifiedHost(host)` in the CLI and use it from both `parseAdvertiseAddress`
and `parsePublicHost`, replacing the ad-hoc `/^(?:0\.0\.0\.0|[0:]+)$/` regex that
misses IPv4-mapped, IPv4-embedded, and leading-zero forms. The predicate refuses
any dotted quad of zeros (including the leading-zero spellings `isIP` rejects),
any all-zero IPv6 literal, and any IPv4-mapped literal whose embedded address is
zero — so `0.0.0.0`, `000.000.000.000`, `::`, `0:0:0:0:0:0:0:0`, `::0.0.0.0`,
`::ffff:0.0.0.0`, `0::ffff:0.0.0.0`, and `::ffff:0:0` all compare alike. The
server has its own copy because it is a separately published artifact; it uses
the same logic.

**Order the refusals malformed, unspecified, then loopback (CLI).** An address
that is not an address fails first; a valid unspecified address fails next; a
valid loopback address keeps its specific, actionable message. The server
refuses malformed and unspecified but, as today, not loopback: the direct
exposure path legitimately uses a loopback candidate, and the CLI is where the
operator is told not to.

The boundary this crosses is each parser's own: it validates root-visible
service configuration before any unit, environment file, install record, or
listening socket is created. No project, terminal-session, or remote-access
authority changes.

## Risks / Trade-offs

- [A value an operator previously used is now refused] → Only values that are
  not addresses or are the unspecified address, which can never pair; the
  failure it replaces arrived minutes later in a browser with no diagnosis.
- [An install that already recorded `[::]:51000` now fails to start after
  upgrade] → The CLI keeps the recorded value by spec, and the server refuses it
  at startup, which is louder than the silent hang it caused before. The
  operator clears it with `--advertise-address ''` or supplies a routable
  address. Documented here rather than migrated silently.
- [The two parsers diverge] → Both call `isIP` and refuse the same unspecified
  set, and each has a regression test over the flag and the environment.
- [The extracted predicate changes `--public-host`] → It now also refuses
  `::ffff:0.0.0.0` and `::0.0.0.0`, which the old regex missed; the existing
  public-host tests still pass and the new cases are covered.

## Migration Plan

None. The change only affects parsing on the next `install`, `upgrade`, or
server start; recorded addresses are not rewritten. A previously recorded
unspecified address is refused loudly at the next start, and the operator clears
or replaces it.
