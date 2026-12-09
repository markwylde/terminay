# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-08
- Reviewer: Claude (agent) for markwylde
- Change: parakeet-hash-locked-install

## In-Force ADR Context Reviewed

Highest ADR sequence in use: 0188.

- openspec/adr/0011-security-trust-boundary-model.md - the PyPI → Parakeet venv install is a supply-chain boundary into the privileged server. This change hardens it in the same spirit as the "sterile config" extension installer.
- openspec/adr/0079-desktop-macos-floor-follows-electron-to-macos-13.md - the lock targets macOS 13 arm64 wheels.
- openspec/adr/0080-extension-installer-is-built-from-npm-libraries.md - the npm-side installer. There is no conflict.
- openspec/adr/0142-custom-dictation-tls-policy-is-request-local.md - dictation network policy. It is unaffected.
- openspec/adr/0185-a-breaking-major-security-fix-is-adopted-with-an-override-and-a-repository-patch.md - npm supply-chain handling relies on dependency scanning. The Python lock is kept as a plain requirements file so scanners still see it.

## Repository-Level ADRs Created

- None: no major durable architectural decisions were introduced by this change.

## Notes

- Hash-locking one runtime's pip install is a tactical hardening of an existing component. The decision is recorded in design.md.
