## MODIFIED Requirements

### Requirement: Creation is attributed at the API boundary
The proxy SHALL inject the owning server ID, bot ID and workload marker into Docker-compatible container, network and volume creation requests, and native Podman equivalents. It SHALL preserve unrelated labels, including Compose metadata, and override caller-supplied Terminay ownership labels. The caller SHALL not choose the proxy identity. Attribution covers requests made through the proxy; it is bookkeeping, not enforcement, and a bot that is root in its own container can reach the engine without it. Existing resources SHALL not be relabelled by ordinary control operations.

#### Scenario: Compose and a direct API client create containers
- **WHEN** Compose or a direct API client creates a container through a bot's socket
- **THEN** it carries that bot's ownership labels and appears in that bot's Containers view

#### Scenario: Two bots create workloads
- **WHEN** two bots create containers concurrently through their own sockets
- **THEN** each new container carries its creating bot's identity

#### Scenario: Root in the bot's container bypasses the proxy

- **WHEN** a bot, as root in its own container, creates a container through the engine socket the proxy itself uses
- **THEN** that container carries no bot attribution and does not appear in the bot's Containers view
