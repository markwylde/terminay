## MODIFIED Requirements

### Requirement: Desktop diagnostics category

Settings SHALL list a **Diagnostics** category under each server that offers `server-diagnostics.v1`, in Terminay Desktop and browser hosts alike, with one **Diagnostics** switch that changes that server's setting. Its description SHALL say that connected phones and browsers report their layout and that Terminay Desktop also records its own performance, and the page SHALL name the folder the server writes to. This device SHALL NOT list a Diagnostics category.

#### Scenario: Desktop diagnostics toggle

- **WHEN** a user turns on Diagnostics under a server
- **THEN** that server's setting changes and no other server's does

#### Scenario: Browser host

- **WHEN** Settings is opened on a phone
- **THEN** the server's Diagnostics category is present and usable

#### Scenario: This device

- **WHEN** a user selects This Mac in Settings
- **THEN** no Diagnostics category is listed
