## Why

A signed-in user expects their account to hold their connections: what they add on one device is there on the next, and what they rename or delete changes everywhere. Today each server has to be switched on by hand, only Desktop can do it, and the whole feature sits behind a setting most people will never find.

## What Changes

- A signed-in device adds every hosted connection it holds to the account, and every one it pairs later. There is no per-server switch. Desktop adds its own server once the user has exposed it.
- Renaming or forgetting a connection on a signed-in device does so on all of them. A deleted server's outstanding invites end where the server can be reached.
- The web app adds, renames and deletes connections as Desktop does.
- A server that cannot be given an invite is still listed, and a new device needs a pairing link for it.
- After a device is removed from a server, new devices need a pairing link for that server until the user allows it again.
- The **Sync servers between devices** setting and the hosted announce flag are removed. **This Mac › Sync** is always listed on Desktop, and the web app shows its sign-in entry wherever a provider is configured.
- From a window on another server's interface, the Sync page only opens the account page in a Local window.
- The web app keeps the account key between visits, as keys the browser can use and nothing can export.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `account-sync`: every connection syncs while signed in; renames and deletions are shared; records may carry no invite; the web app keeps its derived keys; the Desktop setting is gone.
- `connections-and-client-hosts`: what the web host stores, and which actions a window on another server's bundle may ask for.

## Impact

- `packages/protocol`: record format, host account state and actions, one host capability.
- `packages/server-core`, `apps/terminay-server`: an automatic request cannot start an invite chain after a device was removed.
- `electron/account`, `electron/main.ts`, Settings and the shared server list.
- terminay.com: record format, account manager, account storage, session frame messages, `TERMINAY_ACCOUNT_ANNOUNCE`.
- Boundary crossed: client host to account record store, and server to client host for invites. Nothing new reaches a hosted service in the clear.
