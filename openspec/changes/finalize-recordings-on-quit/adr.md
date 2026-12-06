# ADR Review Manifest

## ADR Review Completed

- Date: 2026-12-06
- Reviewer: DeepSeek (fierce-maple:session:7)
- Change: finalize-recordings-on-quit

## In-Force ADR Context Reviewed

- openspec/adr/0047-a-window-is-one-server-running-the-host-bundle.md - Desktop is a protocol-blind connection and presentation shell. This change adds no host-side recording behaviour and no protocol surface; it only finalizes a writer that already exists in the privileged main process. (0047 supersedes 0018, which superseded 0008.)
- openspec/adr/0011-security-trust-boundary-model.md - the recording writer stays in the privileged main process; this change adds no renderer access and no new IPC.
- openspec/adr/0173-a-failed-read-is-not-corrupt-state.md - finalization writes the existing sidecar durably; startup recovery is unchanged and still marks a truly unfinalized recording interrupted.

## Repository-Level ADRs Created

- None: no major durable architectural decision was introduced. The change reuses the server-owned recorder's existing shutdown contract for the desktop host's own writer, and does not change recording ownership, the protocol, or the storage format.

## Notes

The ADR index's titles and Status/Supersedes lines were read. ADR-0008 (server-bundled clients, protocol-blind hosts) is the decision this area runs into, but it is no longer in force: it was superseded by 0018 and then by 0047. The change is coherent with 0047 because it neither adds a host recording surface nor lets a host decode application frames; it finalizes a pre-existing privileged writer on quit. The highest number in use before this change was 0186.
