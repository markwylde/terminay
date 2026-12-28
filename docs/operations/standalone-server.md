# Standalone Server operations

This guide describes the foreground `terminay-server` process and the
operator boundaries around it. The server is a supported standalone artifact
on GNU/Linux x64 and arm64 with glibc 2.31 or newer (Debian 11, Ubuntu 20.04,
or anything newer). It does not
daemonize itself, and a service manager must supervise the foreground process.

The supported way to install, upgrade, and pair one is the `terminay`
command-line installer — `npx terminay daemon install` — documented under
[Installing and upgrading](#installing-and-upgrading). The manual procedure is
its fallback, for hosts the CLI does not support.

Server-installed extensions follow the canonical
[extension operations](./extensions.md) runbook. Supported artifacts include
their own extension installer; extension packages are fetched from npmjs.
Operators do not install system Node/npm or place packages in a project
checkout. Extension packages, receipts, data, and encrypted secret references
live under the configured server data root.

## Configuration and paths

Command-line options take precedence over environment variables. A missing
option uses the documented default:

| Setting | Command-line option | Environment variable | Default |
| --- | --- | --- | --- |
| Stable server identity | `--server-id ID` | `TERMINAY_SERVER_ID` | `local-server` |
| Canonical data root | `--data-root PATH` | `TERMINAY_DATA_ROOT` | `.terminay` |
| Local endpoint policy | `--endpoint VALUE` | `TERMINAY_ENDPOINT` | `loopback` |
| Structured log destination | `--log-sink PATH` | `TERMINAY_LOG_SINK` | host-selected |
| Matching server UI bundle | `--ui-bundle PATH` | `TERMINAY_UI_BUNDLE` | host-selected |
| Reported server version | *(none)* | `TERMINAY_SERVER_VERSION` | `0.0.0` |
| Hosted connection manager | `--app-server ORIGIN` | `TERMINAY_APP_SERVER` | `https://app.terminay.com` |
| Hosted session origin template | `--session-server TEMPLATE` | `TERMINAY_SESSION_SERVER` | `https://<session>.terminay.com` |
| Exposure enabled at startup | `--expose MODES` | `TERMINAY_EXPOSE` | `off` |
| Address or name devices reach the server at | `--public-host HOST` | `TERMINAY_PUBLIC_HOST` | *(unset)* |
| Advertised direct signaling origin | `--direct-origin URL` | `TERMINAY_DIRECT_ORIGIN` | derived from the public host |
| Advertised ICE address | `--advertise-address HOST:PORT` | `TERMINAY_WEBRTC_ADVERTISE_ADDRESS` | derived from a literal public host |
| First port of a pinned ICE range | `--ice-port PORT` | `TERMINAY_ICE_PORT` | *(unpinned)* |
| Length of the pinned ICE range | `--ice-port-span N` | `TERMINAY_ICE_PORT_SPAN` | `4` |
| Source revision reported by the build | *(none)* | `TERMINAY_SERVER_REVISION` | *(unset)* |
| Memory throttle for terminals and other workload (Linux, delegated unit) | *(none)* | `TERMINAY_SESSIONS_MEMORY_HIGH` | `80%` |

The data root is the server's authority boundary. Keep it on a local disk
with owner-only permissions, back it up as one unit, and do not put it below a
project checkout. Project files and explicitly configured recording roots may
remain outside this directory. The current runtime accepts the configured
paths at composition time; packaging is responsible for creating directories
and applying platform permissions.

The foreground readiness record may include the configured data and log paths
so a local operator can find them. `--status` is intentionally redacted: it
reports phase, identity, version, runtime mode, the enabled exposure modes by
name, and whether paths/bundles are configured, but not their values, the
direct origin, or workspace data. Do not redirect readiness
or diagnostics to a public endpoint.

## Foreground commands

```sh
terminay-server --help
terminay-server --version
terminay-server --status --data-root /var/lib/terminay
terminay-server --pairing --data-root /var/lib/terminay
terminay-server --data-root /var/lib/terminay --log-sink /var/log/terminay/server.jsonl
```

`--pairing` asks the running server, through the owner-only socket in its data
root, for the pairing handoff it is currently advertising, and prints one line
per enabled exposure mode. It mints nothing of its own: a pairing room only
exists once the server has registered it, so this command fails with a clear
message when no server owns the data root, and reports `"exposure":"off"` when
the server was never exposed. It never prints a private key, durable browser
credential, or application token.

Each device that opens a pairing link must then be approved on this server:
the foreground process logs an `approval-pending` line with the device name, a
five-character match code, and an approval id, and the operator compares the
code with the one on the device and runs one of:

```sh
terminay-server approvals --data-root /var/lib/terminay
terminay-server approve <approval-id> --data-root /var/lib/terminay
terminay-server deny <approval-id> --data-root /var/lib/terminay
```

A server starts with manual pairing only. A paired administrator signed
in to Desktop can allow the first Puzed account after pairing or from
**Settings › Sync › Add**. Check the server and account before choosing
**Enable account access**. Devices signed in to that account can then
join without a match code. **Cancel** leaves the decision open.

Run `account-access off` to require local approval. A paired administrator
cannot override that choice, replace another account or lift a revocation
hold through remote account approval. When **Add** shows a code, compare
it with the server's list, allow the matching request here, then choose
**Check approval** on the device.

```sh
terminay-server account-access --data-root /var/lib/terminay             # state and requests
terminay-server account-access allow <code> --data-root /var/lib/terminay
terminay-server account-access off --data-root /var/lib/terminay
```

With the daemon, use `daemon account-access` in the same way. Turning access
off ends outstanding invitations. It revokes no device.

These commands talk to the running server through an owner-only socket inside
the data root, which limits local CLI access to the server account.
`terminay-server reset-identity` (with the server stopped) rotates the host
key and revokes every paired device; each one must pair again.

Stop the foreground process with `SIGTERM` for a bounded graceful shutdown.
`SIGINT` is equivalent for an interactive terminal. A supervisor must not
start a second process against the same data root while the first one is
stopping.

## Installing and upgrading

The supported install path is the `terminay` command-line installer. The
manual procedure below it remains available for hosts the CLI does not
support, and is the fallback rather than the default.

### The `terminay daemon` installer

```bash
npx terminay daemon install
```

Run it as your ordinary login. A system-wide install needs root, so the CLI
re-runs itself through `sudo`, which asks for your password once. It calls
`sudo` with the absolute paths of its own Node.js and script, so a Node.js
installed by nvm or fnm under your home works; `sudo npx …` does not, because
`sudo` resets `PATH`. Without a terminal it prints the exact `sudo` command to
run instead.

The CLI resolves a version, verifies it, lays it out on disk, drives systemd,
checks that the server is usable, and then shows the pairing QR code and waits
for a device. Ctrl+C ends pairing; the server keeps running.

Install also leaves a `terminay` command on the machine — `/usr/local/bin` for a
system install, `~/.local/bin` for a user install — that runs the CLI shipped
in the installed release on that release's own Node.js. Every later command is
`sudo terminay daemon …` (or `terminay daemon …` for a user install), with no
`npx`. A `terminay` file the installer did not write is left alone.

"Ready" in `install`, `start`, `upgrade`, and `status` means usable: the health
endpoint is ready, the approval socket answers the way pairing commands reach
it, and the server can start its default shell. A failure names the check, the
detail, and the fix. It does not bundle the server:
it fetches a distribution at install time. It supports GNU/Linux x64 and arm64
with systemd, and refuses to run anywhere else with a message naming the
requirement.

| Command | What it does |
| --- | --- |
| `daemon install [ref]` | Resolve, verify, unpack, write the unit, start, wait for readiness |
| `daemon upgrade [ref]` | Follow the installed channel, stage beside, switch, roll back on failure |
| `daemon upgrade --check` | Report the installed and available release as one line of JSON; change nothing |
| `daemon status` | Unit state, version, channel, readiness, exposure modes |
| `daemon doctor` | Check unit, runtime, account shell, data root, health, socket, terminal, and port; print a fix for each failure; change nothing |
| `daemon start` / `daemon stop` | Wrap the unit and wait for readiness or exit |
| `daemon qr-code` | Terminal QR, pairing URLs, and the approval prompt |
| `daemon approvals` / `approve <id>` / `deny <id>` | The same approvals, non-interactively |
| `daemon account-access` / `allow <code>` / `off` | Whether a Puzed account may add devices without a match code |
| `daemon reset-identity` | Rotate the host key and revoke every device |
| `daemon uninstall [--purge]` | Remove the unit and versions; keep the data root unless purged |

#### Version references

`install` with no reference takes the newest tagged release. `vX.Y.Z` takes
that tag. `main` takes the rolling Nightly prerelease, which is published under
the tag `main-latest` — a release tagged for the default branch would make
`main` ambiguous in every clone. `canary` takes the rolling Canary prerelease,
published under the tag `canary-latest` and rebuilt on every push to the
default branch. Any other branch or commit is built from source on
the target, after a preflight for `git`, `python3`, `make`, and a C++
compiler; the resulting manifest records the built commit and a `source`
channel.

`upgrade` with no reference re-resolves whatever channel the machine is
already on, so a box tracking `main` or `canary` never silently moves onto the
tag stream or the other rolling channel.
A source install has no ordering the CLI can trust, so it must be told what to
move to.

#### Upgrading from inside Terminay

Every server archive carries this same CLI as `bin/terminay`, on the Node
runtime the archive ships, so a running server can upgrade itself with nothing
else installed on the host. The server asks its own upgrader whether its
channel has a newer release when it starts, when a device connects, and once
an hour while a device is connected. It asks nothing while no device is
connected. The request goes to the project's GitHub releases and carries no
server id and no workspace, terminal, or device data.

When there is a newer release, every connected device shows a warning icon on
the header's connections control, and the connection menu offers **Upgrade
server…**. Any paired device may confirm it. The device names nothing but the
request itself: the server upgrades to the newest signed release on the
channel it is already on, and never to an older one. The connection drops
while the server restarts and comes back by itself; terminals keep running
(see [Terminal sessions across restarts](#terminal-sessions-across-restarts)).
If the new release does not report ready, the previous one is started again
and the menu says so.

How the upgrade is carried out depends on the install:

- **User scope.** The server starts `terminay daemon upgrade --user` as its
  own account.
- **System scope.** The server runs unprivileged and cannot restart its own
  unit or write `/opt/terminay`. `daemon install` therefore writes two more
  root-owned units, `terminay-upgrade.path` and `terminay-upgrade.service`.
  The server changes `/var/lib/terminay-upgrade/request`, a file only the
  run-as account can write; systemd answers by running
  `/opt/terminay/current/bin/terminay daemon upgrade --system` as root. That
  command line is fixed in the unit and the file's contents are never read,
  so the run-as account can cause an upgrade to the newest signed release and
  nothing else. A system-scope server installed before these units existed
  shows the upgrade as available with the command to run once on the host;
  that manual upgrade writes them.
- **Container.** See [Running in a container](#running-in-a-container).

`terminay daemon upgrade --check` prints, as one line of JSON, what the server
is told: the installed and available release, whether this install can
upgrade itself, and the outcome of the last attempt. The outcome is also kept
as `upgrade-result.json` beside `versions/`.

#### Verification

Every downloaded archive is checked against its published SHA-256 sidecar and
then against its detached Ed25519 signature, using a public key committed to
the CLI's own source. There is no flag or environment variable that skips it:
the boundary crossed is "release pipeline → operator's machine", and that key
is the only thing making the download trustworthy. A release that cannot be
signed is a release to block, not a check to relax. A source build has no
publisher and therefore no signature, but its manifest is still verified.

#### Install scope and the run-as account

Scope is prompted on a terminal with system scope preselected, and must be
given as `--system` or `--user` when there is no terminal. A system install
needs root and writes to `/etc` and `/opt`; a user install writes under the
invoking account's home and enables login lingering so the service survives
logout.

In system scope the CLI also asks which account the server and its terminals
run as. **This is the security decision in the command**: the daemon's PTYs
run as that account, so the choice decides whose files, keys, and agents a
paired device can reach. A dedicated `terminay` system account is preselected
and created if absent; `--run-as <user>` names an existing login user instead,
and is checked before anything is written.

The dedicated account has a real login shell (`/bin/bash`, or `/bin/sh` without
bash) and no password, because the server starts the account's shell for
every terminal. An account left with `/usr/sbin/nologin` or `/bin/false` would
open terminals that exit at once, so install and upgrade correct the dedicated
account and say so. A `--run-as` account is never changed; install warns when
its shell refuses logins.

#### Layout

| Path | System scope | User scope |
| --- | --- | --- |
| Prefix | `/opt/terminay` | `~/.local/share/terminay` |
| Versions | `<prefix>/versions/<version>` | same |
| Active version | `<prefix>/current` (symlink) | same |
| Install record | `<prefix>/install.json` | same |
| Environment file | `/etc/terminay/server.env` | `~/.config/terminay/server.env` |
| Data root | `/var/lib/terminay` | `<prefix>/data` |
| Unit | `/etc/systemd/system/terminay-server.service` | `~/.config/systemd/user/terminay-server.service` |

Installed versions are immutable once verified; the CLI never edits a file
inside a versioned directory. `current` is replaced by rename, so an interrupt
at any point leaves it pointing at a complete version. Upgrades keep the
active version and one previous, which is what a rollback restores.

The environment file is readable only by the run-as account and never carries
a vault passphrase, a device key, or pairing material — those, and the vault
key, live in the data root, which is the trust boundary. The server id is written once and never
rewritten, because it is the identity paired devices know the machine by.

#### Exposure and the direct origin

Exposure defaults to `hosted,direct`. The direct origin is derived from the
machine's primary address, which is right for a host with a routable address
and wrong for one behind NAT — so the derived value is printed at install.
`--public-host <host>` names the address or name devices reach the machine at
and derives both the direct origin and, for a routable literal address, the
advertised ICE address; `--direct-origin https://<host>:<port>` and
`--advertise-address <host>:<port>` override either one. `--expose`, `--port`,
`--app-server`, `--session-server`, and `--project-root` set the rest.

A lost signaling connection is restored by the server; no restart is needed. A
server that starts while signaling is unreachable runs and keeps registering.
Each failed attempt is logged as a `hosted-remote` `failed` record whose
`reasonClass` is `unreachable`, `closed`, `timed-out`, `refused`, or `other`.

#### Running in a container

The official image, `markwylde/terminay`, runs the server in the foreground as
the container's main process, with hosted and direct exposure on. It needs no
init system, no privilege, and no added capability, and it carries the
`terminay` command, so pairing is one more line:

```bash
docker run -d --name terminay \
  -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay \
  markwylde/terminay
docker exec -it terminay terminay daemon qr-code
```

The two volumes are what outlives the container. `/var/lib/terminay` is the
data root: the host key and the paired devices, so a new container on the same
volume is the same server. `/home/terminay` is where terminals start, and
holds projects, shell history, and agent logins.

`daemon qr-code` shows the pairing links and waits; when a device opens one it
shows the device name and match code and asks for approval. `daemon approvals`,
`daemon approve <id>`, `daemon deny <id>`, and `daemon status` work the same way
through `docker exec`. `daemon install`, `start`, `stop`, and `uninstall`
refuse inside the image: the container runtime manages the container.

`daemon upgrade` works inside the image, and is what **Upgrade server…** in
the connection menu runs. The image's release under `/opt/terminay` is a
baseline. An upgrade verifies the newer release and stages it under
`releases/` on the data volume, and the entrypoint, which stays the
container's main process, restarts the server on it. The container does not
restart, so terminals keep running, and nothing outside the data volume is
written, so it works with a read-only root filesystem. At every start the
entrypoint runs the staged release unless the image's own is newer: the
upgraded release is what runs after `docker restart` and after recreating the
container from the same image, and a newer image pulled later takes over. A
staged release that fails verification is skipped and the image's runs.

After an in-place upgrade the image tag no longer states the running version.
`terminay daemon status`, `terminay daemon upgrade --check`, and the server's
`--version` report the release that is running. An in-place upgrade replaces
the server release only; the image's operating-system packages change when a
newer image is pulled.

##### Recreating the container from inside Terminay (optional)

A container can also be offered a second upgrade mode that pulls the newer
image and replaces the container with one of the same name, volumes, networks,
and ports. It ends every terminal on that server, and the confirmation says
so. It is offered only when the Docker socket is mounted into the container
and the `terminay` account can use it:

```bash
docker run -d --name terminay \
  -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay \
  -v /var/run/docker.sock:/var/run/docker.sock \
  --group-add "$(stat -c %g /var/run/docker.sock)" \
  markwylde/terminay
```

Mounting the Docker socket gives every process in the container, including
every terminal a paired device opens, control of the host's Docker daemon,
which is root on the host. Terminay does not narrow that. Leave the socket out
unless that is acceptable; the in-place upgrade needs none of it.

The image that is pulled is the repository and tag the container was created
from: a moving tag such as `latest` is pulled again, and a version tag moves
to the newer version. It is trusted as any `docker pull` is, and is not
covered by the release signature an in-place upgrade verifies. A container
created from a digest, or with `--rm`, is not recreated. If the replacement
does not become healthy, the previous container is started again. A container
managed by Compose keeps its labels, so Compose still recognises it, but the
image tag in the Compose file should be updated to match.

The server and every terminal it opens run as the unprivileged `terminay`
account, not as root. That account has passwordless `sudo`, so a terminal can
install what a project needs:

```bash
sudo apt update && sudo apt install -y build-essential
```

Packages installed this way live in the container's own filesystem, outside
both volumes, and are gone when the container is recreated. They survive an
in-place upgrade. Build an image `FROM markwylde/terminay` for tools that
should persist.

Anyone who pairs a device can therefore become root inside the container. To
withhold that, run it with `--security-opt no-new-privileges` or
`--cap-drop=ALL`: `sudo` then refuses, and the server runs exactly as before.

Which ports and settings a container needs depends on what connects to it.

**Terminay Desktop, on the same machine or the same network.** Nothing more.
The two commands above are the whole setup: open the hosted link in Desktop. To
use the direct link as well, publish the signaling port with `-p 8443:8443`.
No address is named and no UDP port is published.

**Browsers and phones.** Name the address they reach this machine at, once,
and publish the signaling port and the pinned UDP range:

```bash
docker run -d --name terminay \
  -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay \
  -p 8443:8443 -p 51000-51015:51000-51015/udp \
  -e TERMINAY_PUBLIC_HOST=192.168.1.20 \
  markwylde/terminay
```

On macOS `$(ipconfig getifaddr en0)` prints that address; on Linux
`hostname -I` lists the machine's addresses.

**A Linux host.** Host networking gives the server the machine's real
interfaces, so it needs no address and no published port:

```bash
docker run -d --name terminay --network host \
  -v terminay-data:/var/lib/terminay -v terminay-home:/home/terminay \
  markwylde/terminay
```

This applies to Linux only. On macOS and Windows the container runs inside a
Linux virtual machine, and `--network host` joins that machine's network, not
yours.

##### Why the cases differ

WebRTC carries the session over UDP, separately from HTTPS signaling, and a
connection needs one side to send a packet the other receives.

A server in a container cannot observe the address a client reaches it on. Its
own interface belongs to the container network; the name the runtime gives for
the host resolves to a gateway inside the runtime; and STUN reports the
router's public address. On macOS and Windows that container network exists
only inside a virtual machine. So every address the server can offer about
itself is one a client outside cannot route to.

Terminay Desktop does not need the server to be reachable. It offers its own
real addresses, and a container can send UDP out to them, so the server opens
the path from its side. That is why Desktop connects with nothing configured.

A browser conceals its local addresses behind names only its own machine can
resolve, so the server has nothing to send to, and the browser has to reach the
server instead. `TERMINAY_PUBLIC_HOST` names an address it can reach, and the
published UDP range is where that address answers. The public host must be a
routable literal address for this: a host name, `localhost`, or a loopback
address names the direct origin and nothing else, because a candidate is a
literal address and a browser need not probe a remote loopback one — Firefox
does not. The server says so at startup when no candidate was derived.

`TERMINAY_PUBLIC_HOST` sets two things an operator would otherwise set
separately: the direct origin, `https://<host>:8443`, and the advertised ICE
address, `<host>:51000`. `TERMINAY_DIRECT_ORIGIN` and
`TERMINAY_WEBRTC_ADVERTISE_ADDRESS` still override either one.

A direct link gives Desktop one more route. Desktop signalled through the
direct origin's host, so it also tries that host on each UDP port the server
offers. With the UDP range pinned and published — `-e TERMINAY_ICE_PORT=51000`
with `-p 51000-51015:51000-51015/udp`, or a public host — a server reachable
only at a forwarded address or a DNS name connects to Desktop with no
advertised address at all. A loopback direct origin, such as the image's
default `https://localhost:8443`, carries signaling only: it derives no
candidate and does not configure the UDP route.

##### The pinned UDP range is a budget

Publishing a port means knowing it in advance, so a public host or
`TERMINAY_ICE_PORT` pins the server's ICE ports to a run of consecutive ports.
Every candidate of every connected window takes its own port from that run; a
window that finds it spent gathers no candidate and cannot connect, and the
server logs `ice-range-exhausted`. A container with one network interface and
an advertised address uses two ports per window.

Each browser tab and each Terminay Desktop window is its own connection, so a
person with a workspace window and its Settings window open is two windows. A
device may hold up to eight windows on one server.

The image pins sixteen ports, 51000–51015, which serves about eight windows at
once. The installer's default span of four serves about two.
`TERMINAY_ICE_PORT_SPAN` changes the span; publish the same range. With no public host and no `TERMINAY_ICE_PORT`
the image pins nothing, the server uses ephemeral ports, and there is no such
limit — which is the setup Desktop uses.

##### When it does not connect

- **ICE stays in `checking`, or a peer connects and drops a few seconds
  later.** The client is trying addresses it cannot reach. For a browser or
  phone, check that `TERMINAY_PUBLIC_HOST` is the address that device reaches
  this machine at and that the UDP range is published through Podman/gvproxy
  or Docker. Publishing only the HTTPS listener carries signaling, not the
  session.
- **Desktop does not connect with nothing published.** The server's first
  packet to Desktop is unsolicited inbound UDP. A host firewall that blocks
  inbound connections to Desktop drops it. Allow Terminay in the firewall, or
  use the browser-and-phone command above, which lets Desktop reach the server
  instead.
- **It worked and then stopped after changing network.** A public host given
  as a literal address is the address of the network the machine was on.
  Recreate the container with the new address. Desktop on the same machine
  with nothing published does not depend on it.
- **Several devices, and the newest cannot connect.** The pinned range is
  spent; see above.

Terminay operates no relay for session traffic. When a network defeats every
direct route — client isolation on a guest network, a strict firewall, or
symmetric NAT on both sides — join the server's machine and the device to an
overlay network such as Tailscale. The server gathers the overlay address like
any other and the devices connect over it.

To see which route a peer actually took, compare the selected candidate pair
on both sides. The server writes a `candidate-pair` line to its structured log
(`docker logs`, `--log-sink`, or the journal) with `scope`, `localType`,
`remoteType`, `protocol` and `pairState`; Desktop records the same fields as
`remote.hosted-peer.candidate-pair` in its local diagnostics, beside
`remote.hosted-peer.connection-status` and `remote.hosted-peer.connection-failed`.
Neither side logs candidate addresses or ports. On the server, `host`/`host`
means it reached Desktop's own address; `host`/`prflx` means the client reached
a published port.

One server line is easy to misread. `peerState=connected iceState=disconnected`
about five seconds after an approval, a denial, or a second attempt with the
same link is usually the pairing peer the client has finished with, not a
failing route: pairing uses one short-lived peer and the session a second one,
and a peer that is closed without a goodbye looks exactly like this until the
server retires it. Judge the route by the `candidate-pair` line with
`scope=device`. Desktop closes its pairing peer explicitly, which the server
logs as `peer-closed` instead, and Desktop gives up a peer of its own, and says
so, once ICE has stayed disconnected for 15 seconds.

##### Identity, data, and health

Mount `/var/lib/terminay` as a volume. It holds the server identity, the host
key, the paired devices, and the hosted session origin, so a new container on
the same volume is the same server and paired devices reconnect without
pairing again. The identity is chosen once, on the first start against an
empty volume, and does not follow the container's hostname. The hostname is
only the name shown in pairing links; set it with `--hostname`, since a
container's default hostname is its id.

Only one server may use a data volume at a time. A running server holds an
operating-system lock on `.terminay-server.lock.sqlite` in the volume. The lock
ends when the server process does, however it stops, so a container that is
killed or removed with `docker rm -f` leaves nothing to clear and the next
start proceeds. A paused container still holds it. A second container started
on a volume that is in use exits with `Terminay server did not start: another
server is using its data root`; find the container that holds it, and use it
or stop it:

```sh
docker ps --filter volume=terminay-data
```

`.terminay-server.lock` records which server holds the volume, for that
message. Removing either file does nothing useful and is never needed. Keep the
volume on a local filesystem: the lock is only as reliable as the filesystem's
file locking, and the server does not start on one that cannot provide it.

The server, its terminals, and the `terminay` command all run as the
unprivileged `terminay` account, with `/home/terminay` as the first project
root. That account cannot install system packages; build an image `FROM
markwylde/terminay` to add tools. The image runs with `--cap-drop=ALL`,
`--security-opt no-new-privileges`, and `--read-only` given a writable
`/var/lib/terminay` and `/tmp`.

### Files attached in app windows or dropped on a terminal

When a person attaches a file to a message they send from an app window, the
server writes it to `terminay-attachments` inside its scratch root,
`terminay-<uid>` under its temporary directory (`$TMPDIR`, else `/tmp`). The
server creates the scratch root readable only by its own account, and refuses
to write into it unless it is a real directory owned by that account that no
other account can reach. Clipboard images pasted from a browser
(`terminay-clipboard`) live there too. A
file has no size limit, and the server never removes one it has delivered, so
the directory grows until the operating system clears it. Two things follow:

- Where `/tmp` is a `tmpfs`, as in the container examples here, attachments are
  held in memory and cannot exceed the `tmpfs` size. An upload that does not fit
  fails cleanly: the person is told, nothing is typed, and the partial file is
  removed. Give `/tmp` more room, or point `TMPDIR` at a volume, if people will
  attach large files.
- On a long-lived host that never clears `/tmp`, remove old attachments
  yourself. Nothing reads them after the agent has, so this is safe at any time:

  ```sh
  find "${TMPDIR:-/tmp}/terminay-$(id -u)/terminay-attachments" -type f -mtime +7 -delete
  ```

Files dropped onto a terminal from another machine, whether from Desktop or a
browser, follow the same rules. The server writes them to `terminay-drops` in its
scratch root, in a
new folder for each drop, keeps each file's name, and types the paths into the
terminal. The same `tmpfs` limits and clean-up apply:

```sh
find "${TMPDIR:-/tmp}/terminay-$(id -u)/terminay-drops" -mindepth 1 -mtime +7 -delete
```

The image declares a health check against the server's readiness endpoint,
which listens on loopback inside the container and returns lifecycle status
only. `terminay daemon status` reports readiness, the version, and the source
revision the image was built from.

##### The systemd installer in a container

`daemon install` is a systemd installer, and a stock `node:*` image does not
run systemd; `daemon install` refuses it. Running systemd as a container's
PID 1 is possible and is not the supported container path — use the image.
Where it is done deliberately, the installer's pinned range is four ports, and
the advertised address must be a routable one, never loopback:

```bash
docker run -d --name terminay-systemd \
  --privileged --tmpfs /run --tmpfs /run/lock \
  --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw \
  -p 8443:8443 -p 51000-51003:51000-51003/udp \
  node:24-bookworm \
  /bin/sh -c 'apt-get update -qq && apt-get install -y -qq systemd dbus && exec /lib/systemd/systemd'

docker exec -it terminay-systemd bash
npx terminay daemon install --system --run-as root --public-host 192.168.1.20
npx terminay daemon qr-code
```

`--public-host 192.168.1.20` is shorthand for `--direct-origin
https://192.168.1.20:8443 --advertise-address 192.168.1.20:51000`.
`daemon qr-code` for an installed systemd service, run as root against a
service owned by another account, uses `sudo` to reach that account's
owner-only socket, so `sudo` must be installed. It runs that step on the
installed release's own Node.js, so the service account never needs to execute
the operator's. QR output defaults to a hosted,
browser-compatible link; use `--mode direct` only when copying a link into
Terminay Desktop.

The foreground server can also be run by hand from an unpacked archive, under
any supervisor, with the same options the image sets:

```sh
terminay-server \
  --data-root /var/lib/terminay \
  --expose hosted,direct \
  --http-host 0.0.0.0 --http-port 8443 \
  --public-host 192.168.1.20
```

From a second shell, as the same user and with the same `--data-root`:

```sh
terminay-server --pairing --data-root /var/lib/terminay   # hosted and direct links
terminay-server approvals --data-root /var/lib/terminay   # pending match codes
terminay-server approve <approval-id> --data-root /var/lib/terminay
```

#### Pairing from the terminal

`daemon qr-code` (alias `daemon pairing-url`) asks the running server for its
live pairing URLs over the data root's owner-only socket, renders a terminal
QR for the hosted URL when hosted exposure is on and the direct URL otherwise,
prints every URL with its expiry and mode, and then waits. A hosted link opens
in a browser or in Desktop; a direct link is for Desktop only, so a phone
camera is never pointed at one by default. When a device requests
enrollment it shows the device name and match code and asks for approval; a
room seconds from expiring is replaced and the code redrawn. `--no-wait`
prints and exits, and `--mode hosted|direct` selects which URL is rendered.

Approval still happens only on the host, and the match code is still compared
by a human. The CLI never prints a host key or a device key.

### Installing by hand

Where the CLI cannot run, the archives are installable directly. Each Linux
architecture has one self-contained
`terminay-server-<version>-linux-<arch>.tar.gz`, published with a `.sha256`
sidecar and an Ed25519 `.sig` beside it. The archive carries its own pinned
Node runtime, the compiled server, the production dependency closure including
the native `node-pty`, the matched UI bundle, and the selected WebRTC runtime,
so the target needs neither Node nor a compiler. The default branch also
publishes two rolling channels under stable asset names: the Nightly `main`
channel on the `main-latest` prerelease, and the Canary `canary` channel on the
`canary-latest` prerelease. Verify the sidecar and the signature before
staging, and compare `revision` in the archive's `artifact-manifest.json` — not
`version` — to decide whether a rolling channel moved. The full contract is
in the [release install and update policy](./release-update-policy.md), and the
[systemd example](#systemd-linux) below is the unit the CLI writes.

## Exposure

A standalone server is not remotely reachable until it is configured to be.
`--expose` is that decision, standing for the data root:

| Value | Effect |
| --- | --- |
| `off` (default) | Not remotely reachable. |
| `hosted` | Registers with the hosted relay at its `--session-server` origin. |
| `direct` | Serves its own signaling endpoint at `--direct-origin`. |
| `hosted,direct` | Both, sharing one room, one host key, and one device registry. |

**Hosted exposure** provisions a stable session origin from
`--session-server` (default `https://<session>.terminay.com`) and persists it
in the data root as `remote-session-origin.v1.json`, so paired devices
reconnect across restarts without pairing again. `<session>` is replaced by a
32-character id and must sit in the leftmost DNS label, so every server keeps
its own browser origin. Pairing links open the manager at `--app-server`
(default `https://app.terminay.com`). Changing the Session Server mints a new
origin.

To test against a preview environment of the hosted manager, set both:

```sh
terminay-server \
  --expose hosted \
  --app-server https://app-pr123.dev.terminay.com \
  --session-server 'https://<session>-pr123.dev.terminay.com'
```

The dashes keep every preview host one label under `dev.terminay.com`, so one
wildcard DNS record and certificate cover them all.

**Direct exposure** serves the signaling endpoint from this process at
`/signal` on the origin `--direct-origin` names, so no hosted relay is
involved. It requires the authenticated HTTP listener, and `--http-port` must
be the port that origin advertises:

```sh
terminay-server \
  --data-root /var/lib/terminay \
  --expose direct \
  --http-host 0.0.0.0 --http-port 8443 \
  --direct-origin https://box.example.test:8443
```

**Direct mode is authenticated by the server host key, not by TLS.** The
listener presents a certificate the server generates into its own data root
(`direct-tls.v1.json`, owner-only). A client verifies the host key's signature
over the transport transcript and the DTLS fingerprints before any credential
crosses, exactly as it does for the hosted relay; the certificate plays no
part in that decision and is not something to distribute or pin. An attacker
who controls the network path to the endpoint can deny service or relay opaque
DTLS packets, and nothing more.

**Only the server itself registers as the host.** The server's own host dials
its `/signal` endpoint over `127.0.0.1`, and the endpoint accepts host
registration only from a loopback peer address; a LAN peer can join as a
client but can never take the host slot. Two consequences follow. `--http-host`
must be a wildcard (`0.0.0.0`, or `::` on a dual-stack host) or `127.0.0.1`,
so the host can reach it. And anything on the server's own machine that forwards remote traffic to
`/signal` (a reverse proxy, `ssh -L`, `kubectl port-forward`, a userspace port
forwarder) makes every remote peer look like loopback, so through it host
registration is first-come again. Forward from another machine, or don't
forward `/signal` that way.

Browsers cannot accept that self-signed listener, so direct mode is for
Terminay Desktop. Operators who want browser access keep a reverse proxy with
a real certificate in front, as before.

**Pairing over HTTP is for this machine only.** The authenticated listener
answers `/api/devices/enroll`, and accepts the pairing token as a credential,
only for a peer whose connection address is loopback. That holds whatever
`--http-host` binds and whatever headers a request carries. A device on any
other machine pairs through hosted or direct signalling and waits for you to
approve its match code, so a captured QR grants nothing on its own. The same
forwarding caveat applies here, and it matters more: a reverse proxy, `ssh -L`
or port forwarder on the server's own machine makes remote peers look like
loopback, and through it they could enrol without approval. Run a proxy for
browser access on another machine, so the server still sees the real peer.

Both modes advertise the same one-time pairing room and differ only in the
origin a client reaches it through. A hosted link takes the form
`<app-server>/?s=<session-id>&hostName=…#<secret>`; a direct
link takes the form `https://<direct-origin>/v1/?hostName=…#<secret>`. The
secret is always in the fragment, so it never reaches a request line, a proxy
log, or the signaling endpoint. A device paired one way reconnects the other
without pairing again.

### Controlling exposure from a client

A connected Desktop or browser client manages a running standalone server's
exposure from Settings → Remote Access, or from the connection menu, exactly
as it does for Desktop's own server ([ADR-0120](../../openspec/adr/0120-every-server-host-serves-runtime-exposure-control-over-the-application-protocol.md)).
It shows whether the server is exposed, its current pairing link, waiting
approvals, trusted devices and live connections. It offers **Expose this
server…**, **Create pairing link**, approve, deny, revoke, close connection,
stop, and **Reset server identity**. Only admin-scoped connections, which
every paired device and local client is, may use these controls.

- **Expose this server…** starts the modes named by `--expose`, or hosted
  exposure when `--expose` names none. A server started without `--expose`
  therefore provisions its hosted session origin at start, unless
  `--remote-origin` names one. Direct exposure starts at runtime only on a
  server started with `--expose direct`, because its listener is prepared at
  startup.
- **Stop** closes every mode's pairing room and reconnect registration and
  closes live remote connections. Terminals, the local endpoint, and
  server-owned work keep running. A client that stops exposure over a remote
  connection receives the result and is then disconnected. Reaching the
  server again needs the local endpoint or a restart.
- **Runtime changes are not persisted.** `--expose` (`TERMINAY_EXPOSE` in the
  `terminay daemon` environment file) remains the standing decision, and every
  start applies it again.
- **Reset server identity** on a running server rotates
  `remote-host-key.v1.json`, revokes every device, and re-registers each
  running mode under the new key. It is the online form of the
  `terminay-server reset-identity` command.

The operator commands `approvals`, `approve`, `deny`, and `--pairing` act on
the same room and approval queue as these client controls.

## Network, pairing, and revocation

The default endpoint policy is `loopback`. Expose a standalone server only
through an explicit remote-access configuration and a firewall policy that
allows the selected signaling/TURN traffic. WebRTC signaling and TURN carry
encrypted transport traffic; they do not grant access by themselves. Keep
STUN/TURN credentials in the server vault or deployment secret store, never in
the connection-manager profile or a public unit file.

Pairing requires the one-time room secret, a new device key, and the
operator's approval of the match code shown on both the device and this
server. Revocation is server-side: revoke the device or
stop exposure in the remote-access administration surface. Forgetting a local
profile only removes client metadata and is not revocation. See
[remote access](../features/remote-access.md) for credential lifetimes,
expiry, reconnect, and live-connection behavior.

### Push notifications

A server that is exposed through hosted signaling also pushes its
notifications to paired devices that have the Terminay PWA installed and
notifications turned on. There is nothing to configure on the server.

- **What it reaches.** The server makes outbound HTTPS requests to the
  connection manager beside its own session origin, `https://app.<hosted
  domain>/v1/push` (`https://app.terminay.com/v1/push` by default). A firewall
  that allows hosted signaling but blocks that host stops push and nothing
  else.
- **What it sends.** A per-device token and one sealed payload of 3072 bytes.
  The payload is encrypted with a key only that server and that device hold;
  the hosted service and the browser vendor cannot read it. Each push states
  the server's current notification count and, where there is one to show, the
  terminal and project it concerns.
- **Where it is kept.** `push-enrolments.v1.json` in the data root, owner-only
  like the host key. It holds one routing id, key, and token per paired device
  and no push subscription. Deleting it is safe: each device enrols again the
  next time it connects.
- **When it stops.** Revoking a device or resetting the server identity ends
  that device's enrolment. A server exposed only through direct self-hosted
  signaling, or one that cannot reach the connection manager, sends no push
  and is otherwise unaffected; a failed push is retried a few times and then
  dropped, and never delays a terminal or a connected client.

The standalone vault unlocks itself at startup (ADR-0118). On first start the
server writes a random key to `<data-root>/vault/headless-v1.key`, readable only
by its account, and every later start unlocks with it. Nothing needs to be
configured, and restarts and upgrades keep the vault unlocked.

- **Operator-managed secret.** Pass a passphrase on an inherited descriptor with
  `--vault-unlock-fd FD` (for example from a service-manager credential). It is
  tried first, and a vault unlocked that way gets no key file.
- **Converting a passphrase vault.** Start once with `--vault-unlock-fd FD
  --vault-convert-to-key-file`. The server writes the key file, and later starts
  unlock with or without the descriptor. An interrupted conversion is finished
  or discarded on the next start.
- **When the vault stays locked.** The server log says why, for example
  `vault is locked: … does not unlock …`, and how to fix it. A command that needs
  a secret reports "The server vault is locked" to the client. The server never
  deletes or rewrites a key file that does not match; restore the right one, or
  move `vault/headless-v1.json` aside to start an empty vault.

Secret values must only be available to the provider callback while unlocked. A
vault key, browser credential, or provider credential must not be placed in
`TERMINAY_*` environment variables, service-manager arguments, logs, or support
bundles. There is no pairing PIN;
a leftover `TERMINAY_REMOTE_PAIRING_PIN` variable makes the server refuse to
start until it is removed.

## Service-manager examples

Both examples keep the server in the foreground. Replace the paths, user, and
version with values from the installed artifact. The standalone support matrix
currently covers Linux; the launchd example is a reference for a future
macOS-hosted composition and is not evidence of standalone macOS support.

### systemd (Linux)

`/etc/terminay/server.env` should be readable only by the service account:

```ini
TERMINAY_SERVER_ID=workstation-a
TERMINAY_SERVER_VERSION=1.2.3
TERMINAY_DATA_ROOT=/var/lib/terminay
TERMINAY_LOG_SINK=journal
TERMINAY_ENDPOINT=loopback
```

`/etc/systemd/system/terminay-server.service`:

```ini
[Unit]
Description=Terminay Server (foreground)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=terminay
Group=terminay
WorkingDirectory=/var/lib/terminay
EnvironmentFile=/etc/terminay/server.env
ExecStart=/opt/terminay-server/bin/terminay-server
Restart=on-failure
RestartSec=5s
KillSignal=SIGTERM
KillMode=process
OOMPolicy=continue
OOMScoreAdjust=-500
Delegate=cpu memory pids
DelegateSubgroup=server
CPUWeight=1000
TimeoutStopSec=15s
StandardOutput=journal
StandardError=journal
NoNewPrivileges=true

[Install]
WantedBy=multi-user.target
```

After creating `/var/lib/terminay` with owner-only permissions:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now terminay-server.service
sudo systemctl status terminay-server.service
journalctl -u terminay-server.service -f
```

`KillMode=process` is required when terminal sessions are kept across restarts
(see [Terminal sessions across restarts](#terminal-sessions-across-restarts)).
With the default kill mode, stopping the unit ends the session holder and every
shell it holds. `terminay daemon install` writes it, and `terminay daemon
upgrade` adds it to a unit that predates it before it stops the service.

The unit has no `PrivateTmp=true`, and must not have one. A private `/tmp` is
created for each run of the service and deleted when that run stops, but the
terminals the session holder keeps outlive the run. After one restart every
held shell, and every shell the same holder starts later, would have a `/tmp`
that no longer exists, and tools such as `claude` fail with `ENOENT` on
`mkdir /tmp/...`. The server keeps its own scratch files in an owner-only
per-account directory instead (see above), which is what makes sharing `/tmp`
safe. A release manifest says whether its release is built that way
(`sharedTmpSafe`); `terminay daemon install` and `upgrade` write `PrivateTmp`
only for a release that is not, and an upgrade switches it between stopping
the old release and starting the new one, restoring it on rollback. A server
that finds itself started under a private `/tmp` anyway (because an older CLI
performed the upgrade) asks the system-scope upgrade helper to repair the unit,
once the helper is idle; a user-scope server reports it in `terminay daemon
status`, and `terminay daemon upgrade` repairs it.

### launchd (reference only)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>dev.terminay.server</string>
  <key>ProgramArguments</key>
  <array><string>/opt/terminay-server/bin/terminay-server</string></array>
  <key>WorkingDirectory</key><string>/var/lib/terminay</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>TERMINAY_DATA_ROOT</key><string>/var/lib/terminay</string>
    <key>TERMINAY_ENDPOINT</key><string>loopback</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>StandardOutPath</key><string>/var/log/terminay/server.out</string>
  <key>StandardErrorPath</key><string>/var/log/terminay/server.err</string>
</dict>
</plist>
```

Do not add a shell wrapper that backgrounds the process. A launchd supervisor
must send `SIGTERM` and retain the exit status for diagnostics.

## Terminal sessions across restarts

Terminal sessions are kept across restarts by default. Set
`TERMINAY_SESSION_HOLDER=0` in the service environment to turn that off;
terminals then end with the server, as they did before. It is also off on its
own for a data root whose path is too long for the holder's local socket.

Shells are not children of the server. They run in a **session holder**, a
small detached process per data root that the server starts on demand. When the
server stops, restarts, upgrades, or crashes, the holder keeps the shells
running and buffers up to 1 MiB of each one's most recent output. The next
server to start on the same data root reattaches to them, and every terminal
tab comes back with its output and its running process.

The holder ends its sessions and exits when no server has attached for longer
than the **Keep terminals running after quit** setting (5 minutes by default,
or until the machine restarts). A machine restart or logout ends them.

What it keeps in the data root, all owner-only:

| Path | Contents |
| --- | --- |
| `session-holder/<generation>.sock` | The holder's local socket. Never a network listener. |
| `session-holder/<generation>.json` | The holder's pid, build, protocol versions, and the credential a server must present. Treat it like a key. |
| `session-tails/<session-id>` | The last output of a session that ended while no server was attached. Deleted when its tab is closed. |

`session-tails/` is the one place terminal output is written to disk outside
recordings. It holds at most 1 MiB per ended session and nothing for a session
that is running. Include or exclude it from backups accordingly, and leave it
out of support bundles.

A server from a newer build does not replace a holder that still has sessions.
It asks the old one to accept no new sessions, starts a second holder for new
ones, and the old one exits when its last session ends. Seeing two holders after
an upgrade is expected.

To end every held session by hand, stop the server and run:

```sh
terminay-server end-sessions --data-root /var/lib/terminay
```

It prints how many holders and sessions it found and how many remain, and exits
non-zero if a running server still owns them. `terminay daemon uninstall` runs
it for you. If the server binary is gone, `kill <pid>` (SIGTERM) on the pid in
`session-holder/<generation>.json` does the same: the holder saves each
session's last output, ends its shells, and exits.

## Memory and CPU pressure

On Linux the server keeps itself apart from what its terminals run, so one
runaway test suite cannot take every terminal down with it.

- `OOMPolicy=continue`: when the kernel kills a process a terminal started, the
  kill is logged and the service keeps running. Without it, systemd stops the
  whole unit.
- `OOMScoreAdjust=-500` (system units): the server and its session holders are
  among the last processes chosen when memory runs out. Shells, the extension
  host, the server desktop and agent command-line programs run at the ordinary
  score of 0, so they are chosen first.
- `Delegate=cpu memory pids` with `DelegateSubgroup=server`: the server owns its
  control group and lays it out at start:

  | Group | Holds | CPU weight |
  | --- | --- | --- |
  | `server/` | the server | 1000 |
  | `holders/` | session holders | 1000 |
  | `workload/sessions/<id>/` | one terminal's processes | below `workload/` |
  | `workload/extensions/` | extension hosts | below `workload/` |
  | `workload/desktop/` | the server desktop | below `workload/` |
  | `workload/strays/` | anything but a session holder found in `holders/` at start, until it exits | below `workload/` |
  | `workload/` | all of the above | 100, with `memory.high` |
  | `adopted/` | processes found in the top-level group at start, until they exit | — |

  `memory.high` makes the kernel throttle and reclaim the workload before the
  host runs out of memory; it never kills. `TERMINAY_SESSIONS_MEMORY_HIGH` sets
  it as a percentage of memory available to the service (`70%`), a size in
  powers of 1024 (`12G`), or `max` for none. The default is `80%` of the smaller
  of the host's memory and any `MemoryMax=` above the server.
- `CPUWeight=1000`: under contention the unit gets a larger share than an
  ordinary service or container. Inside it, the server and holders outweigh
  the workload ten to one; the workload still uses every CPU they leave idle.
- **Reserved memory** (system units): the server sets `memory.min` on `server/`
  (10% of memory, at most 2 GiB) and `holders/` (5%, at most 512 MiB), so the
  kernel never evicts what they use and the server does not wait for its own
  pages to come back from disk. The kernel honours this only when every group
  above grants some too, so Terminay also writes two drop-ins under
  `/etc/systemd/system`: `terminay-server.service.d/00-terminay.conf` and
  `system.slice.d/00-terminay.conf`. Each sets `MemoryMin=` to 15% of memory, at
  most 2.5 GiB. It is a reservation: when nothing else can be evicted, the kernel
  ends a process elsewhere, such as one a terminal started, instead of stalling
  the server. Only memory the server and holders use is held back.
- **Disk priority** (system units): the same service drop-in sets
  `IOWeight=1000` and delegates `io`, and the server weights itself and its
  holders ten to one over the workload. The kernel honours IO weights only with
  the `bfq` scheduler or a configured `blk-iocost`. With `none` or
  `mq-deadline`, common on virtual machines, they change nothing
  (`cat /sys/block/*/queue/scheduler`).

`terminay daemon install` writes these directives and `terminay daemon upgrade`
adds any that are missing, keeping values you set. The drop-ins are written by
both and removed by `terminay daemon uninstall`. To change one of their values,
set it in your own drop-in, such as the `override.conf` that `systemctl edit`
makes, which sorts after ours. A server whose unit lacks
`OOMPolicy=continue` or delegation asks the upgrade helper to repair it, once
per boot. On systemd before 254, which ignores `DelegateSubgroup=`, and in a
container, the server runs without the layout and logs why; the policy and the
scores still apply.

Check the layout:

```sh
systemd-cgls -u terminay-server.service
journalctl -u terminay-server.service | grep 'resource isolation'
G=/sys/fs/cgroup/system.slice/terminay-server.service
cat $G/server/cpu.weight $G/workload/cpu.weight $G/workload/memory.high
cat /proc/$(systemctl show -p MainPID --value terminay-server.service)/oom_score_adj
cat $G/../memory.min $G/memory.min $G/server/memory.min   # none may be 0
```

The `resource isolation` line names `"memoryProtection":"granted"` when every
level grants it. `not granted` on a system install means the drop-ins are
missing or overridden: run `sudo terminay daemon upgrade`, then
`sudo systemctl restart terminay-server`. `strays` counts the processes moved out of
`holders/` at that start.

The host matters too:

- **Swap or zram.** With no swap, anonymous memory cannot be reclaimed and the
  kernel reaches the out-of-memory killer sooner. A modest zram device gives
  `memory.high` room to work.
- **systemd-oomd.** Do not set `ManagedOOMMemoryPressure=kill` on this unit or
  its slice: it would kill whole terminal groups under pressure.
- **Containers.** Docker and Podman containers a terminal starts run under
  their own daemon, outside this unit. Give heavy ones `--memory` and `--cpus`.

## Terminay MCP

The server gives agents in its terminals Terminay MCP, the same tools, approvals,
app windows, and connected MCP servers as Desktop. It is on by default. Turn it
off from a connected client in **Settings > AI > Terminay MCP**; turning it off
ends every agent's access at once, cancels its waiting approval requests, and
closes its app windows. The permission groups on that page decide what is
allowed, asked first, or never allowed.

Every terminal the server starts gets two variables: `TERMINAY_CONTROL_SOCKET`,
the server's local control socket, and `TERMINAY_CONTROL_TOKEN`, a credential
for that terminal alone. A token the server process itself inherited, for
example because it was started from a Terminay terminal, is never passed on.
With Terminay MCP off, terminals get neither.

To register Terminay MCP with an agent CLI, use **Install** for that agent on
the same Settings page. The registered command is the Node binary running this
server followed by the absolute path of `server/dist/mcpEntry.js`. Nothing has
to be on `PATH`, so the command works inside the container too. A server
running from an installed release names both through the installation's
`current` link — `/opt/terminay/current/…`, `~/.local/share/terminay/current/…`,
or `<data-root>/releases/current/…` in a container — so the registration keeps
working across upgrades and rollbacks.

An agent whose `terminay` entry differs from what the server would write shows
**Changed** and is never overwritten on its own. **Replace** writes the server's
entry over it and leaves the rest of that agent's configuration alone. A
registration made by an older server, which names a release directory under
`versions/`, needs one Replace per agent.

What it keeps in the data root, all owner-only:

| Path | Contents |
| --- | --- |
| `terminay-mcp-control.sock` | The control socket, unless it is placed in `$XDG_RUNTIME_DIR` or the temporary directory because the data root's path is too long for a socket. Never a network listener. |
| `mcp-capabilities.v1.json` | Digests of the terminal tokens, so terminals kept across a restart keep working. No token can be read back from it. |
| `mcp-connected-servers.v1.json` | The MCP servers connected for agents. Their credentials are in the vault. |
| `app-windows/` | App windows, kept as long as their terminals. |

If the socket has nowhere to go, the server does not start. It prints why, for
example:

```text
Terminay's data directory is at a path too long for a local socket. … Start Terminay with a shorter data directory.
```

Use a shorter `--data-root`, or set `XDG_RUNTIME_DIR` to a short directory only
the server's user can write.

## Server desktop

A standalone server on Debian can show a desktop. Run `firefox` (or any other
graphical program) in a terminal on the server and its window appears on the
desktop: a small XFCE session with a panel, an applications menu, a list of
open windows, and a terminal launcher.

**Show Desktop**, the monitor icon beside the notifications bell, opens a
dropdown with a live view of the desktop. **Open in tab** opens it as a tab in
the project or Home you are looking at, where it moves, splits, and closes like
any other tab; its menu can also move it to Home or another project. You can
open as many desktop tabs as you like. They share one connection: the tab you
used last gets the keyboard, mouse, and clipboard and sets the desktop's size,
and the others show the same picture until you click one.

The desktop runs as ordinary processes on the same host and under the same
account as the server and its terminals. There is no virtual machine and no
container. A program on the desktop has that account's home, files, and
network, exactly as the same program started from a terminal would.

It is offered on **Debian Linux** and in the **official container image** only.
On any other host the dropdown says the desktop is not supported there and why,
and nothing is started. The server built into Terminay Desktop has no desktop
of its own, so the icon appears only while the window is on a standalone
server.

### Who can use it

Anyone who is in Terminay on that server. Pairing is the trust point: a paired
device can already open a shell there, and the desktop gives it nothing a
shell does not. The desktop belongs to the server, not to a project, so every
project and every paired device sees the same windows.

One device controls the desktop at a time. The first to open it has the
keyboard and mouse; everyone else watches. **Take control** takes it from
whoever has it, and they are told who took it. **Give up control** keeps you
watching.

### Nothing listens on the network

The desktop is reachable only through a Terminay connection. Terminay starts
its own display server (TigerVNC's `Xtigervnc`) for this and never uses or
changes a VNC or X session you already run, or `~/.vnc`.

- The display server opens no TCP or UDP port. It listens on one unix socket
  in an owner-only directory inside the server's data directory.
- It is started under a system-call filter that removes its ability to open
  network sockets at all, so it cannot be told to dial out either.
- The X display accepts only clients holding a cookie in an owner-only file.
- Screen updates and input travel over the paired device's existing Terminay
  connection, and the server filters what a client may send.

`terminay daemon doctor` checks the first three on a running desktop and
fails if one is not true. It also says whether the desktop is set up and
whether the setup helper is installed. To see for yourself:

```bash
ss -lntup | grep -i vnc      # prints nothing
```

Because the desktop's programs do have the network, a browser on the desktop
browses from the server. That is the point of it, and the same as running
`curl` in a terminal there.

### Setting it up

The first time you click **Show Desktop**, the dropdown says what is needed and
offers **Set up desktop**. Setup installs a fixed list of stock Debian
packages with `apt-get install --no-install-recommends` and nothing else:

```
tigervnc-standalone-server tigervnc-tools xfwm4 xfce4-panel xfce4-settings
xfce4-terminal xfdesktop4 x11-xserver-utils dbus-x11 xauth fonts-dejavu-core
fonts-noto-color-emoji adwaita-icon-theme python3 python3-seccomp
chromium firefox-esr
```

None of them enables or starts a service. The last two are browsers, about
700 MB between them, so `chromium` and `firefox` are there to run; install any
other program you want yourself. The desktop does not need the browsers: a
server whose desktop was set up before they were part of setup keeps working,
`terminay daemon doctor` says which one is absent, and running setup again
adds it. The dropdown shows
each step and a progress bar. You can close it; setup carries on, and the
dropdown shows where it has got to when you open it again.

The server is unprivileged and never runs the package manager. It asks root
in one of two ways, and neither lets a client or the server choose what is
installed:

- **System-scope install.** `terminay daemon install --system` leaves a second
  root helper beside the upgrade helper, `terminay-desktop-setup.path` and
  `terminay-desktop-setup.service`. The server changes a trigger file; systemd,
  as root, answers by running `terminay daemon desktop install`, whose command
  line is fixed in the unit and takes no arguments. Nothing written to the
  trigger is read. An install made by an older release gets the helper the next
  time root runs `sudo terminay daemon upgrade --system`.
- **Official image.** The image's account is root-equivalent by design. The
  server runs the same command through `sudo -n`, on the CLI in the image's own
  root-owned release directory, with a cleared environment.

Progress is recorded in `/run/terminay-desktop-setup/status.json`, which root
writes and the server only reads.

### Setting it up by hand

Where the server has no way to ask root, the dropdown shows one command to run
on the server and a **Check again** button instead. That is the case for a
user-scope install, a container with no passwordless `sudo`, and a system-scope
install that has no desktop helper yet.

```bash
sudo terminay daemon desktop install
```

In a container, run it from the container's host:

```bash
docker exec -u root <container> terminay daemon desktop install
```

The command must run as root, works on Debian only, takes no options, and
exits at once when everything is already installed. If another package
manager holds the lock it waits up to two minutes. If an earlier install was
interrupted it finishes that first. Run it again after a failure; the dropdown's
**Try again** does the same.

A container's packages live in the container. Recreating it from an image
without them returns the desktop to "needs setup", and setup has to be run
again.

### Using it

New terminals on the server are given `DISPLAY` and `XAUTHORITY` while the
desktop runs, so graphical programs just work. A terminal opened before the
desktop was set up does not have them; open a new one. To start a program on
the desktop from such a shell, use the display number shown in a desktop tab's
menu:

```bash
DISPLAY=:765 firefox
```

In a container, Chromium may exit as soon as it starts, saying `No usable
sandbox!`. Its sandbox needs to create a user namespace, and Docker's default
confinement refuses that to an unprivileged account. Firefox starts there, so
use Firefox in a container. Terminay never starts a browser with its sandbox
turned off.

The number is 765 unless something else already has it, in which case
Terminay takes the next free one and leaves the other display alone. A server
that already has a display of its own (`DISPLAY` or `WAYLAND_DISPLAY` in the
service's environment) keeps it for its terminals.

The desktop takes the size of the controlling device's desktop tab in use.
Viewers, the dropdown, and the other tabs see it scaled to fit; just opening the
dropdown never resizes it. Clipboard text is shared with the controlling device only, and
with one remote desktop at a time, a bot's or the server's.

The desktop keeps running when the server restarts or is upgraded, with the
programs on it still open, the same way terminals do. If the display server
itself crashes, Terminay starts it again on the same number; programs that
were open on it are gone, and every desktop tab reconnects.

### Limits

- **Software rendering.** There is no GPU. Video and WebGL work, slowly.
- **No audio.**
- **One desktop.** Every tab shows the whole desktop, not one program. Programs
  keep running while no tab shows it.
- **The server must share `/tmp` with its terminals.** X clients find the
  display through a socket in `/tmp/.X11-unix`. A service unit with
  `PrivateTmp=true` hides that from the programs it starts, so the desktop is
  reported as unsupported with that reason. The installer writes no
  `PrivateTmp`. To correct a unit that has it, run
  `sudo terminay daemon upgrade --system`, which rewrites the unit and
  restarts the service.

### Turning it off

**Turn off desktop…** in a desktop tab's menu ends the session and the display server.
Every window on the desktop closes, including those of programs started from
terminals, so Terminay asks first when any are open. Programs that have no
window, or that survive losing their display, are not ended: turning the
desktop off does not kill what you started.

While it is off, new terminals get no display, and finishing setup does not
start it. **Turn on** starts it again. The choice is remembered across
restarts.

`terminay daemon uninstall` ends a running desktop and removes the setup
helper. It does not remove the Debian packages; `apt-get remove` them yourself
if you want them gone.

## Bot browsers on AppArmor hosts

A bot's desktop runs Chromium with its sandbox on, and the sandbox creates a
user namespace. On a Linux host where AppArmor mediates user namespaces (AppArmor
4 on a 6.x kernel, for example Debian 13), Docker's default container profile,
`docker-default`, refuses that, and Chromium exits at start. Terminay never
turns the sandbox off and never runs bot containers unconfined. It ships an
AppArmor profile instead, `terminay-bot`: Docker's `docker-default` (pinned to
Moby v28.0.0) with one added rule, `userns,`. Every other rule, including every
`/proc` and `/sys` deny, is kept. See ADR-0120.

**System-scope installs manage it.** `sudo terminay daemon install` and
`sudo terminay daemon upgrade` (and the upgrade helper, which runs as root)
write `/etc/apparmor.d/terminay-bot` (root, 0644) and load it with
`apparmor_parser -r -W`. An upgrade does this even when there is nothing newer,
and the release being installed applies it again before it starts. An install
still on a release from before this profile gains it on the next upgrade after
that release, or at once with:

```sh
sudo terminay daemon upgrade
```

A failure to write or load it is printed as a warning; the install or upgrade
still completes. A host without AppArmor, or without `apparmor_parser`, is left
alone. `daemon uninstall` removes the file but leaves the loaded profile in the
kernel, so bot containers that are still running stay confined; it is gone at
the next boot.

**How the server chooses.** On a Docker engine that reports AppArmor, the server
runs two short containers from the bot image (bot user, bot seccomp profile, no
network) the first time it starts or checks a bot: one tries `unshare -Ur true`
under the engine default, and, if that is refused, one tries it under
`--security-opt apparmor=terminay-bot`. Bot containers use `terminay-bot` only
when the first is refused and the second works. The answer is kept until the
server restarts. A bot container created under a different choice is out of
date: a stopped bot is recreated on its next start, keeping its home; a running
bot shows **Recreate to update**. Podman, and engines without AppArmor, are not
probed.

When both are refused, the bot's container starts under the engine default and
`/tmp/terminay-browser.log` in the container begins with a line saying user
namespaces are refused and the host has no `terminay-bot` profile.

**User-scope installs, the container image, and Docker hosts the server does
not run on** have no root step of their own. Load the profile on the host that
runs the Docker engine, as root, then restart the server:

```sh
# Copy the profile from a system-scope install, or from
# apps/terminay-cli/src/apparmor.ts (BOT_APPARMOR_PROFILE), to:
sudoedit /etc/apparmor.d/terminay-bot
sudo chown root:root /etc/apparmor.d/terminay-bot
sudo chmod 0644 /etc/apparmor.d/terminay-bot
sudo apparmor_parser -r -W /etc/apparmor.d/terminay-bot
```

Check it is loaded with `sudo aa-status | grep terminay-bot`, and that a bot
container uses it with
`docker inspect -f '{{.AppArmorProfile}}' terminay-bot-<id>`.

## Backup, restore, upgrades, and incidents

Before an upgrade, stop the server, copy the complete data root to a separate
backup location, and record the artifact version and server identity. The data
root holds the vault key beside the vault, so a copy of it can read every vault
secret: store backups where only the operator can read them. Restore
to a new data root first; never overwrite the only copy of a failed or
corrupt root. Keep the failed root read-only for diagnosis. A rollback changes
the server artifact and points it at the validated restored root; it does not
silently replace a remote server or rotate its identity.

The current composition exposes lifecycle and migration primitives but does
not yet ship a complete archive installer, automated backup command,
rollback command, or service-manager package. Those remain release gates in
[Task 20](../tasks_completed/20-security-release-and-operations.md). The procedure above
is the required operator runbook until those commands are packaged.

### When the server cannot write

When storage refuses a command, the client shows why, and the server log
carries the underlying error and path. Terminals that are already open keep
streaming, so an open terminal does not show that writes are working.

| Client message | Fix |
| --- | --- |
| The server's disk is full | Free space on the filesystem named in the log, then retry. |
| The server's disk quota is exceeded | Free space or raise the quota of the account that runs the server. |
| The server's storage is read-only | Find why the filesystem is mounted read-only (often a disk error) and remount it. |
| The server does not have permission to access its data folder | Give the account that runs the server ownership of the data root. |
| The server does not have permission to access that file or folder | Fix the permissions of the path named in the log. |

Terminay does not warn before a disk fills; monitor the data root's free space.

### Starting a corrupt store fresh

State files are replaced durably, and a crash or power loss should leave the
old file or the new one (ADR-0088). If a file is still unreadable:

- `<file>.previous` is the last good copy of a canonical file (workspace,
  settings, macros, automations, extension registry). The server loads it on
  its own, keeps the bad file as `<file>.corrupt-<timestamp>`, and says so on
  stderr, for example `its saved server-settings state was unreadable and was
  restored from its last good copy`.
- Credentials and caches have no `.previous`. A corrupt one is kept as
  `<file>.corrupt-<timestamp>` and starts empty: re-pair devices and enter
  vault secrets again. Push re-enrols on its own. The paired-device list
  (`remote-devices.v1.json`) is one of these: it is never rolled back to an
  older list, which could let a revoked device back in, and stderr says every
  device must pair again.
- A canonical file with no good `.previous` stops startup. The log names the
  store, for example `its saved workspace state is unreadable`, and the
  server exits with status 1 and changes nothing on disk.

To start that store fresh, stop the server, back up the data root, then move
the file and its `.previous` aside, for example
`mv workspace.v3.json workspace.v3.json.corrupt-manual`, and start the server.
It creates the store empty. Keep the moved files until you no longer need
them for diagnosis.

The bot sessions directory also holds `index.sqlite`, an index of the
session directories beside it (ADR-0200). The session directories are the
record; the index is rebuilt from them. A corrupt index is set aside as
`index.sqlite.corrupt-<timestamp>` and rebuilt on its own. After the same
data root has been run by a server older than this index, the index no longer
matches the directories: stop the server, delete `index.sqlite` and its
`-wal` and `-shm` files, and start it. The first start after that, like the
first start of a version with the index, reads every session directory once
before bots are ready.

For incident diagnostics, collect:

1. `terminay-server --status` output;
2. the service-manager phase/exit status and bounded recent logs;
3. artifact version, target architecture, protocol version, and server
   identity;
4. migration or integrity errors plus the path of the preserved failed root;
   and
5. hosted remote WebRTC JSON lines from stderr and `--log-sink` (peer/ICE
   state, channel readyState, application-lane counters). These lines must
   not contain terminal content. Pair them with the Desktop Diagnostics
   folder when the host is Terminay Desktop, and with the browser's
   `[terminay-session]` console lines when the client is a framed PWA.

Remove pairing URLs, PINs, device keys, browser credentials, vault material,
provider credentials, terminal output, command history, project paths, and
filenames before sharing a support bundle. Terminay diagnostics are local and
telemetry-free by default.

## Local Docker server

This section describes a development image built from
`apps/terminay-server/Dockerfile`, not the official image. To run Terminay in
a container, use `markwylde/terminay` as described under
[Running in a container](#running-in-a-container).

The repository includes a local standalone-server image and Compose example. The
image runs the foreground CLI as an unprivileged `terminay` user, keeps the root
filesystem read-only when Compose is used, and persists only `/var/lib/terminay`.
The unauthenticated probe surface is limited to lifecycle status:
`GET /healthz` is liveness and `GET /readyz` is readiness. Neither endpoint
returns paths, credentials, project data, or runtime diagnostics.

From the repository root:

```sh
docker compose -f apps/terminay-server/docker-compose.local.yml build
docker compose -f apps/terminay-server/docker-compose.local.yml up -d
curl -fsS http://127.0.0.1:8080/healthz
curl -fsS http://127.0.0.1:8080/readyz
docker compose -f apps/terminay-server/docker-compose.local.yml ps
docker compose -f apps/terminay-server/docker-compose.local.yml logs -f terminay-server
docker compose -f apps/terminay-server/docker-compose.local.yml down
```

To run the image without Compose:

```sh
docker build -f apps/terminay-server/Dockerfile -t terminay-server:local .
docker run --rm --init --read-only --cap-drop=ALL \
  --security-opt no-new-privileges:true \
  --tmpfs /tmp:rw,noexec,nosuid,size=64m \
  --publish 127.0.0.1:8080:8080 \
  --volume terminay-data:/var/lib/terminay \
  terminay-server:local
```

This is a local lifecycle/health vertical slice. The plain standalone CLI does
not yet compose an authenticated UI/protocol listener, so this image is not
evidence that a Desktop client can connect to a remote server over the health
port. Remote UI transport remains a separate server-composition/release gate.
Do not publish port 8080 to an untrusted network; it is an orchestration probe,
not an authenticated application endpoint.
