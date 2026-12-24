## Why

The web app at `app.terminay.com` lists server names and nothing else. To learn whether a server is on, busy, or waiting for you, you must open it, which downloads its whole workspace (about 4 MB), one server at a time. The page has also outgrown its layout: signing in and notifications sit in cards under the list, servers cannot be reordered or told apart at a glance, and nothing explains how to set up a new one.

## What Changes

**In the web app (terminay.com repository)**

- A new layout: the server list on the left, the selected server's details on the right. On a phone the list fills the screen and a server opens over it with a **Servers** back button.
- The header holds a bell (notifications, for this device and each server) and, at top right, the account: name and avatar when signed in (avatar only on a phone), a **Sign in** link when not. Neither is in the list any more.
- Each row has a coloured avatar and three lines: name and one small ring per active workflow; online state and "3 busy"; CPU, memory and disk with the critters of running bots.
- Servers are reordered by holding a row for one second and moving it, or with Alt+Up and Alt+Down. There are no drag handles.
- Each server can be given a colour and an icon, and **Live status** can be turned off for it. Order, colour, icon and this switch are kept on the device.
- **Add server** becomes a short guided setup covering a server that already runs and one that does not exist yet.
- The page uses Terminay's design tokens and has its own Dark, Light or System choice, dark by default as in Terminay.

**In Terminay (this repository)**

- A server can answer a small **summary** over WebRTC to a paired device, without a workspace connection: CPU, memory, disk, open projects, busy terminals, active workflows and running bots. It is about 450 bytes, at most 4 KB.
- A connection used for a summary can do nothing else, does not count as a connected device, and displaces no window.
- The manager may use a saved device key to ask for a summary. Until now only a server's own page used it.

The app never waits for a summary: the list draws at once from this device, and each row fills in by itself. A summary is a claim by the server, so it is checked, labelled as reported by the server, and can affect only that server's row.

## Capabilities

### New Capabilities

- `server-summaries`: the summary a server gives a paired device, what it contains, what the connection may do, and how a client checks it.

### Modified Capabilities

- `remote-access`: the manager's surface; who may use a vaulted device key; how a summary connection leaves the handshake bound.
- `connections-and-client-hosts`: the manager's list and details; online state shown by the manager; what it stores; the ticket it may receive.
- `server-owned-workspace-state`: what the manager may store about a server.

## Impact

- `packages/protocol`: the summary shape, its limits, its checker and shared test vectors.
- `packages/server-core`: a summary service over the existing activity, workflow, bot, workspace and host counter sources, and disk space, which is new.
- `apps/terminay-server`, `electron`: the hosted peer host answers `/api/summary` for standalone and embedded servers.
- terminay.com: manager page, styles, stored preferences, a summary client, the relay's host rule (device clients on the App Server host), and the critter package in the app's vendored files.
- Order of release: either side can ship first. A server without summaries shows as online with "Update it to see status".
- Not included: syncing order, colour or icon through the account; bot pictures (a bot with one shows its critter); workflow or terminal names; any text line written by a server; a server-side switch for summaries; summaries in Desktop.
