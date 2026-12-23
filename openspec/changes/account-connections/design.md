## Context

ADR-0230 made an account optional and put single-use server invites, sealed on the device, in a store that cannot read them. It also had a person choose each server. In use that read as broken: signing in moved nothing. This change keeps the sealed records and the invites, and changes who decides what goes in: signing in does.

ADRs in force that constrain this: 0011 (trust boundaries), 0013 as narrowed by 0230, 0115 (settings places), 0230.

## Goals / Non-Goals

**Goals:** one list of connections per account, the same on every signed-in device; add, rename and delete from any of them; nothing uploaded while signed out.

**Non-Goals:** revoking a device on a server when a connection is deleted; syncing window layout, notifications or last-opened times; polling; polishing the pages beyond what the new model needs.

## Decisions

**A record may have no invite.** The sealed plaintext takes one of three closed shapes: a server with an invite (unchanged), a server without one, and a deleted server (`serverId`, `deletedAt`, and `chainId` if one was known). The outer envelope, its version byte and its length do not change, so the store learns nothing new and existing records stay valid. An expired invite reads as none rather than making the record unreadable. Alternative: wait to upload until an invite exists. Rejected, because a server that is off would be missing from the list for no visible reason.

**One settle step per server.** Every trigger (sign-in, a list fetched, a pairing, a rename, a connection) runs the same idempotent step for a server the device holds, and the step alone decides what to write:

| Record | This device | Result |
| --- | --- | --- |
| none | never recorded it here | create it |
| none | recorded it before | keep the connection, show it as not in the account |
| deleted | recorded it before the deletion | forget the connection |
| deleted | paired it since, or signed in since | write it again |
| live | any | agree the name, refresh the invite if the server is connected |

Names are merged against the name last agreed: a local rename is written, a rename in the record is applied, and the record wins when both changed.

**A missing record never deletes anything.** The store is untrusted. If absence meant deletion, a faulty or hostile store could empty every device. A deletion is therefore a sealed record of its own. A store that replays an old one is caught by its date being earlier than the device's own entry. Deletion records are removed after 90 days, since the store holds 100 records for an account.

**Removing a device still wins.** ADR-0230 let only a person start a chain after a revocation. With automatic starts the server has to enforce that: `/api/invites/start` answers `ended` with `deviceRemoved` unless the request says `again`, which clients send only when the user presses **Allow**. The record stays, without an invite.

**The web app mints through the session frame.** The manager never holds a ticket. After the frame has authenticated as a paired device it asks the manager whether this server needs an invite, spends a second ticket on the same peer, and hands back the server's answer. The manager accepts it only for the frame's own origin and only as the answer to its own question, and takes the server's identity from its vault rather than from the message.

**The web app keeps its derived keys.** They are stored in IndexedDB as non-extractable `CryptoKey` objects. Without them, adding or renaming would need a round trip through the provider after each reload. The raw account key is still discarded after derivation. Someone who can open the browser profile can use the list without signing in again; the device keys beside it already give them those servers.

**Windows on another server's bundle keep their place.** They get no account state. One new capability, `accountPage`, has one action that opens the Sync page in a Local window. Such a window could already rename or forget a saved connection; when that would now reach the account, Desktop asks in its own dialog first.

**No setting and no announce flag.** Being signed out is the off state.

## Risks / Trade-offs

- [An account and its key now reach every server the user has] → joining is announced on every connected client, revoking blocks new joins until allowed, and the page says what signing in does.
- [A guest on someone's server signs in, and their other devices can then join it] → no new authority: a paired device could already ask for an invite. The server announces each join.
- [A Desktop still on a Canary build does not know deletions] → it can write a deleted server back once. It is a Canary-only state and ends with an update.
- [Clock skew] → a deletion is compared with when the device first recorded the server, not with its last visit, so ordinary skew does not matter.

## Migration Plan

Publish the web app first: it reads every record existing Desktops write. Then release Desktop. A deployment that still sets `TERMINAY_ACCOUNT_ANNOUNCE` starts normally, and the variable can be removed afterwards. Rolling the web app back leaves records without invites counted as unreadable and nothing lost.

## Open Questions

ADR-0230 decisions 2 and 5 and its second and third consequences need superseding in part. ADR-0231 records that.
