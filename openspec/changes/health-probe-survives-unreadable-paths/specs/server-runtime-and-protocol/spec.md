## ADDED Requirements

### Requirement: The health probe contains a request it cannot read

The server's unauthenticated health probe listener SHALL answer a `GET` or `HEAD` request whose target cannot be parsed as a URL with `400` and a fixed body that does not repeat the target, under the same security headers as its other responses. It SHALL answer any other method that reaches its request handler with `405` whatever the target. It SHALL keep serving after either.

#### Scenario: Unreadable request path

- **WHEN** a client sends `GET // HTTP/1.1` or `HEAD // HTTP/1.1` to the health port
- **THEN** the listener answers `400` with its security headers, and no body for `HEAD`
- **AND** a following `GET /readyz` is answered

#### Scenario: Refused method with an unreadable path

- **WHEN** a client sends `POST // HTTP/1.1` to the health port
- **THEN** the listener answers `405`
