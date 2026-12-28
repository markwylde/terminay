# Account access contract, version 1

A Terminay Server mints invites only for the one account its owner allowed
(ADR-0238 and ADR-0243). This is what a client of that server, including the hosted manager,
builds against. The types and helpers are in
`packages/protocol/src/accountAccess.ts`, and the fixed vectors and exchanges in
`packages/protocol/test/fixtures/account-access-v1.json`.

## The proof

```
proof = base64url(HMAC-SHA-256(record-id key,
  "terminay account v1 server access\n" + serverId + "\n" + hostPublicKey))
```

The record-id key is the one `deriveAccountKeys` gives. `hostPublicKey` is the
server's pinned Ed25519 key, base64url, as in its account record. The result is
43 characters. A server keeps only `base64url(SHA-256(proof))`, taken over the
proof's text.

Send a proof to the server it names and nowhere else. Never log it or store it.

## Requests

Each is a request on the server's `api` lane and spends one connection ticket,
as `/api/invites/*` does.

| Path | Body | Answer |
| --- | --- | --- |
| `/api/account-access/status` | `ticket`, `accountProof?`, `offer?` | `{version:1, access, canEnable?:true}` |
| `/api/account-access/enable` | `ticket`, `accountProof` | `{version:1, access:"allowed"}` on success |
| `/api/invites/start` | `ticket`, `accountProof`, `again?` | an invite answer, or `consent-required` |
| `/api/invites/refresh` | `ticket`, `accountProof`, `chainId`, `inviteId?` | an invite answer, or `consent-required` |
| `/api/invites/end` | `ticket`, `chainId` | `{status:'ended', deviceRemoved}` |

`access` is `allowed`, `other-account` or `manual-only`. A refused request
answers `{status:'consent-required', code?}`. `code` is present when a proof was
sent: the first 64 bits of the proof's digest as `XXXX-XXXX-XXXX-XXXX`.

`/api/devices/enroll-invited` takes no proof: the joining device holds no
account key there. It is refused unless consent stands.

## What a client must do

1. Upload nothing about a server until it has answered `allowed` to this
   account. No answer, an error, or no such path is not `allowed`.
2. Where a reached server answers anything else, or `Not found`, end the known
   chain and delete the account's record. Keep the saved connection and its
   credential.
3. Desktop can ask for `offer:true` on a read. Only an undecided server with
   no revocation hold can return `canEnable:true` alongside `manual-only` to
   a paired administrator proving an account. The read changes nothing.
   On Add or after successful manual pairing, ask in the host's own dialog.
   Only explicit confirmation for this account and pinned server can send
   `enable`. It spends a fresh ticket bound to the calling device peer and
   rechecks policy before saving the first approval. It mints no invite.
   Explicit refusals and account changes require local administration.
4. To be listed for an administrator, make a `start` request. It is refused and
   recorded, one per asking device, at most eight. Show its `code`.

Clients omitting `offer` receive exactly `version` and `access`. Servers
omitting `canEnable` still support the operator workflow where available.
A client holds no consent flag of its own. Whether an account may enrol is the
server's answer each time.

## Mixed versions

| Server | Client | Result |
| --- | --- | --- |
| Without this contract | Current | `Not found`: nothing is uploaded, and an existing record is removed |
| Current | Without this contract | No invite is minted or renewed. The old client may still upload a name and address |
| Downgraded after consent | Any | The older server sets the consent state aside and mints for any paired device |

Release Terminay and the hosted manager together, Terminay first.
