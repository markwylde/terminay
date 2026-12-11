## ADDED Requirements

### Requirement: The GitHub token goes only to GitHub

When `GITHUB_TOKEN` is set to a non-empty value, the CLI SHALL send it as a bearer `authorization` header only on a first, unredirected HTTPS request whose URL host name is exactly `api.github.com` or `github.com`. A request the CLI makes by following a redirect SHALL carry no `authorization` header, whatever its host. Every other request, including the source build's Node runtime download, SHALL carry no `authorization` header.

#### Scenario: First request to a GitHub host

- **WHEN** `GITHUB_TOKEN` is set and the CLI's first request for a URL goes to `api.github.com` or `github.com`
- **THEN** that request carries `authorization: Bearer` with the token

#### Scenario: Redirect to an asset host

- **WHEN** `GITHUB_TOKEN` is set and a request is redirected to another host, such as the release-asset CDN
- **THEN** the redirected request carries no `authorization` header

#### Scenario: Redirect back to GitHub

- **WHEN** `GITHUB_TOKEN` is set and a request is redirected, in one hop or several, to `github.com` or `api.github.com`
- **THEN** every redirected request carries no `authorization` header

#### Scenario: Non-GitHub download

- **WHEN** `GITHUB_TOKEN` is set and a source build downloads the pinned Node runtime from `nodejs.org`
- **THEN** that request carries no `authorization` header

#### Scenario: Look-alike host

- **WHEN** `GITHUB_TOKEN` is set and the CLI requests a host that only resembles GitHub, such as `evil.github.com`, `github.com.evil.example` or `objects.githubusercontent.com`
- **THEN** that request carries no `authorization` header

#### Scenario: Token unset or empty

- **WHEN** `GITHUB_TOKEN` is unset or empty
- **THEN** no request carries an `authorization` header, including requests to `api.github.com`
