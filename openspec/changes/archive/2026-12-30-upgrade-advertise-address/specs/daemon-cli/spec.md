## MODIFIED Requirements

### Requirement: Advertised ICE address flag

`daemon install` and `daemon upgrade` SHALL accept `--advertise-address <host>:<port>`, validate it as a literal IPv4 or IPv6 address with a port before writing anything, record it in the install record, and write it into the service environment so the server offers it as an additional ICE candidate. `upgrade` with neither `--advertise-address` nor `--public-host` SHALL keep the recorded value, because an upgrade is not the moment to change how a server is reached. `--advertise-address ''` SHALL remove it.

The CLI SHALL refuse a value whose host is not an IPv4 or IPv6 address, and SHALL refuse the unspecified address: `0.0.0.0` and the all-zero IPv6 address in every spelling, including `::` and the IPv4-mapped `::ffff:0.0.0.0`. An unspecified address names no peer, so it can never be a working candidate; refusing it while the operator can still see the value is the only place the mistake and its cause are close enough together. Every IPv4 literal the CLI accepts today stays accepted, and the IPv4 refusal keeps its message.

The CLI SHALL refuse a loopback host, naming the machine's routable address as the value to use instead. A browser is not obliged to send connectivity checks to a remote loopback candidate and Firefox does not, so a loopback address produces a server that pairs from one browser family and hangs with no diagnosis from the other. The routable address is reachable by every browser and is the address a published container port already answers on.

The CLI SHALL print, after an install that supplied one, the UDP port that must be reachable for the advertised candidate to work, because forwarding that port is a step the CLI cannot take on the operator's behalf.

When a systemd install is already on the selected release, `daemon upgrade` SHALL apply supplied address flags to the service environment and install record, restart the service once, and report the settings applied or cleared. A public host updates the direct origin and derives an advertised address if the host is a routable literal. A name or loopback host keeps the recorded candidate unless an explicit advertised address is supplied. An explicit advertised address, including an empty value, takes precedence. The active release stays the same.

When a systemd upgrade switches releases and the operator supplies an address flag, the CLI SHALL save the requested settings in the service environment and install record, then restart the upgraded service once so it reads those settings. It SHALL report the settings applied or cleared and warn if the service has yet to report ready after the restart.

#### Scenario: Install with an advertised address

- **WHEN** `daemon install --advertise-address 192.168.2.218:51000` runs
- **THEN** the service environment carries that address and port
- **AND** the install record carries it
- **AND** the output names UDP port 51000 as the port that must be reachable

#### Scenario: A valid IPv6 advertised address is accepted

- **WHEN** `daemon install --advertise-address [2001:db8::20]:51000` or `daemon install --advertise-address [::ffff:192.168.1.20]:51000` runs
- **THEN** the service environment carries that address and port
- **AND** the install record carries it

#### Scenario: Malformed address is refused before anything is written

- **WHEN** `--advertise-address` is not a literal address and port, such as `box.example.com:51000` or a bracketed string that is not an IPv6 address such as `[1:2:3:4:5:6:7:8:9]:51000`
- **THEN** the command fails naming the value, and no unit, environment file, or version is written

#### Scenario: An unspecified advertised address is refused

- **WHEN** `--advertise-address 0.0.0.0:51000`, `--advertise-address [::]:51000`, or `--advertise-address [::ffff:0.0.0.0]:51000` runs
- **THEN** the command fails, the message says the address is unspecified, and no unit, environment file, or version is written

#### Scenario: A hostname is refused

- **WHEN** `--advertise-address box.example.com:51000` runs
- **THEN** the command fails and says an ICE candidate must be a literal address

#### Scenario: A loopback address is refused

- **WHEN** `--advertise-address 127.0.0.1:51000` or `--advertise-address [::1]:51000` runs
- **THEN** the command fails, says a browser need not send connectivity checks to a loopback candidate, and tells the operator to use the machine's routable address
- **AND** no unit, environment file, or version is written

#### Scenario: Upgrade keeps the advertised address

- **WHEN** `daemon upgrade` runs with neither `--advertise-address` nor `--public-host` on a server installed with one
- **THEN** the upgraded service keeps the recorded advertised address

#### Scenario: Clearing the advertised address

- **WHEN** `daemon upgrade --advertise-address ''` runs
- **THEN** the recorded advertised address is removed and the server returns to gathered candidates only

#### Scenario: An already-current upgrade clears the advertised address

- **WHEN** a systemd install is already on the selected release and the operator runs `daemon upgrade --advertise-address ''`
- **THEN** the environment and install record omit the advertised address, the service restarts once, and the output confirms the clear

#### Scenario: An already-current upgrade changes the public host

- **WHEN** a systemd install is already on the selected release and the operator runs `daemon upgrade --public-host 10.0.0.9`
- **THEN** the environment and install record carry the new public host, direct origin and advertised address, the service restarts once, and the output reports the settings

#### Scenario: An explicit advertised address overrides what a public host derives

- **WHEN** both flags are supplied on an already-current systemd install
- **THEN** the public host determines the direct origin and the explicit candidate is recorded and used, including removal when its value is empty

#### Scenario: A version-changing upgrade sets the running service's advertised address

- **WHEN** a systemd upgrade switches releases and supplies only `--advertise-address 192.168.1.20:52000`
- **THEN** the environment and install record carry the new address, the upgraded service restarts with it, and the CLI reports the address

#### Scenario: A version-changing upgrade clears the running service's advertised address

- **WHEN** a systemd upgrade switches releases and supplies only `--advertise-address ''`
- **THEN** the environment and install record omit the address, the upgraded service restarts without it, and the CLI confirms the clear

#### Scenario: Readiness is delayed after applying address settings

- **WHEN** systemd restarts the upgraded service with the saved settings and the readiness wait expires
- **THEN** the CLI warns that the restarted service has yet to report ready
