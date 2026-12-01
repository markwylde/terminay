## MODIFIED Requirements

### Requirement: Configured hosted endpoints

Hosted access SHALL use an **App server** (manager origin, default `https://app.terminay.com`) and a **Session server** (origin template with `<session>` once in its leftmost label, default `https://<session>.terminay.com`). A session origin SHALL be the template filled with the session id, and an id SHALL be recovered only by matching the template. No component SHALL derive one endpoint from the other or assume `app.` or `terminay.com`.

#### Scenario: Production defaults

- **WHEN** a server uses the default endpoints
- **THEN** its hosted pairing link is on `https://app.terminay.com` and its stable session origin is `https://<session-id>.terminay.com`

#### Scenario: Preview endpoints

- **WHEN** the App server is `https://app-pr123.dev.terminay.com` and the Session server is `https://<session>-pr123.dev.terminay.com`
- **THEN** the hosted pairing link is on `https://app-pr123.dev.terminay.com`
- **AND** the stable session origin is `https://<session-id>-pr123.dev.terminay.com`
- **AND** a client parsing that link with the same endpoints recovers the same session id

### Requirement: Desktop presents the hosted endpoints

Desktop **Settings › Remote access** SHALL present **App server** and **Session server** as two fields that default to the production values and SHALL show the validation message when a value is rejected. The embedded server SHALL use the saved pair for every hosted pairing link and session origin it advertises.

#### Scenario: Developer points Desktop at a preview

- **WHEN** a developer sets App server `https://app-pr123.dev.terminay.com` and Session server `https://<session>-pr123.dev.terminay.com` and creates a pairing link
- **THEN** the link opens the preview manager, which frames the session at `https://<session-id>-pr123.dev.terminay.com`

#### Scenario: Invalid value in Settings

- **WHEN** a developer enters a Session server without `<session>` in its leftmost label
- **THEN** the field shows the validation message and the previous valid pair stays in effect
