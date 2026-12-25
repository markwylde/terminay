## Context

ADR-0231 made signing in the choice for every connection, and let any admitted device mint an invite. Issue #1632 makes admission by account the server owner's choice.

## Goals / Non-Goals

**Goals:** server-enforced consent, bound to one account, reversible and durable; no upload before it; a published contract for the hosted manager.

**Non-Goals:** passkeys or OTP; identity-provider changes; lost-device guidance (#1633); the hosted manager's own code.

## Decisions

**1. The invite authority holds consent.** Boundary: *client ↔ server authorization*. `ServerInviteAuthority` is already the one synchronous owner of every mint and redemption, so consent lives in its state and every path checks it there. No caller can skip it. Chains exist only under the current consent: changing or withdrawing it ends them all in the same write.

**2. An opaque per-server proof.** Boundary: *hosted client ↔ server*. `accountProof = HMAC-SHA256(record-id key, "terminay account v1 server access\n" + serverId + "\n" + hostPublicKey)`. A server id is not unique, so the pinned host key is bound too: a rogue server claiming the same id learns nothing it can replay. It reuses the record-id HKDF key, which clients already keep as a non-extractable key, under a message that cannot collide with a record id (a server id has no newline). The server stores only its SHA-256. It is unlinkable between servers and reveals no key, token or subject. Trust model: the proof says "this request comes from a client holding the key of the approved account". It grants nothing alone: a request must also spend a ticket of an unrevoked device. A paired device that never held the account key cannot produce it.

**3. Only the owner grants.** Boundary: *paired device ↔ server owner*. No application-protocol or `api` lane operation turns consent on. Desktop grants for its own Local server from its main process, on the user's answer in the Local bundle. A standalone administrator grants with `terminay-server account-access allow <code>`, choosing a request a signed-in client made. The code is 64 bits of the proof's hash, so a paired device cannot grind a proof that shows the same code.

**4. Eligibility is its own request.** Boundary: *client ↔ account store*. `/api/account-access/status` mints nothing. A client writes a new record only after a fresh `allowed`. `Not found` (an older server), a timeout or any other answer is not approval.

**5. Opting out deletes the record, not the connection.** Boundary: *account store ↔ saved credentials*. A deletion record tells other devices to forget their credentials, so withdrawal removes the stored record instead; absence is never deletion.

**6. State version 2.** A version 1 state loads with its chains retired and consent undecided. An older build rejects version 2 and sets the file aside.

**7. An explicit allow also lifts a removal.** Turning access on from off clears `endedByRevocation`. A repeated `start` never changes consent, so **Allow new devices** after a revocation works only where consent already stands.

**8. A reset server identity turns consent off.** A device revocation keeps it, so the existing revocation rules are unchanged.

**9. States.** `undecided` → `allowed` (owner allows) or `declined` (owner declines or turns off); `declined` → `allowed`; `allowed` → `allowed` for another account (ends chains) or `declined`; identity reset → `undecided`. Only `undecided` is ever asked about, so another account signing in is not prompted; Settings says another account is allowed. `start`, `refresh`, `holds`, `lookup` and `redeem` all check the state, and ending chains notifies the listeners that close invited handshakes. `end` needs no proof: it only reduces access, and a signed-out client still owes it.

**10. Redemption carries no proof.** The joining session frame never holds the account key. Redemption checks that consent stands; chains exist only under the current consent, so that is the approved account's chain.

**11. The question is asked after a user action.** Desktop raises it after an exposure or a sign-in in this run, never at startup, so nothing takes focus by itself (UI rules 49 and 50).

**12. The session-side bridge is unchanged.** The framed session receives an invite from its manager and enrols with it; consent is checked by the server at redemption, and a refusal reaches the frame as the existing signed invite refusal. Manual pairing and reconnect do not touch consent.

**13. Offline opt-out.** `AccountState` keeps each entry's record id until the record is deleted and its last known access, so every later read of the account retries. A write conflict refetches and deletes the newer revision. Allowing again drops the pending removal.

**14. State stays in `remote-invites.v1.json`.** The file name is the store's, not the schema's. Upgrading keeps `joined`, `retired` and `endedByRevocation`.

## Risks / Trade-offs

- [An older client still writes name and address records for a new server] → the server mints nothing for it; a current client removes the record when it reaches the server.
- [An older server still mints for any paired client] → a current client asks it for nothing, ends the chain it knows and removes the record; a copy already made lasts up to 30 days.
- [A server downgraded after this change sets the version 2 file aside: it loses consent and `endedByRevocation`, and mints for any paired device] → documented in the contract.
- [A changed account key no longer matches] → the owner allows again; this is a trust decision.
- [A standalone owner must copy a code] → accepted: it keeps the grant on the server.

## Rollout

Release both together, Terminay first. Until terminay.com#204 ships, the old manager still uploads a name-and-address record for any saved server (a current client removes it on reaching the server) and cannot obtain or renew invites even for an allowed one.
