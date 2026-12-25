## Context

`ExtensionInstaller.installResolved` materializes a package (lifecycle scripts disabled), validates it, probes it, then compared the id's owner before committing. The probe starts the package's code in a temporary host with the id's directories, permissions and secret broker. That crosses the extension identity boundary for secrets and data. The late check also ran after the slot was renamed into `packages/`, leaving an unowned directory.

## Goals / Non-Goals

**Goals:** no code of a refused package runs; the installed extension is untouched.

**Non-Goals:** refusing at preview time; changing built-in reconciliation; changing how the probe host works.

## Decisions

- Move the ownership check to directly after manifest validation, before the receipt and probe. It is a move, not a second check: `confirm` runs inside the installer's serial queue against one registry snapshot, so nothing can change the owner between check and commit.
- Keep it in `installer.ts` rather than the `composition.ts` probe callback, so every probe implementation is covered.
- A release built-in stays exempt: its id is release-owned and may replace an older record.
- Not before materialization: that would be a second check against the unvalidated preview manifest, to save only a download on a rare refusal.
- Not at preview time: it changes what Settings shows and is not needed to stop the code running; `confirm` must check anyway.

## Risks / Trade-offs

- [The package is still downloaded and unpacked before refusal] → materialization runs no package code, and the validated manifest is the id the probe would use.
