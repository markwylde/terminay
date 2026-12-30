# ADR Review Manifest

ADR review completed for this change.

- ADR-0038 keeps the MDX preview on its existing isolated host.
- ADR-0064 scopes MDX execution to the project root.
- ADR-0197 keeps the MDX preview's opaque iframe and gesture requirements for actions outside the preview.

The resource handoff follows the existing isolated execution model and applies the bundle's guest-owned URL behavior to imported assets. No new durable ADR is needed.
