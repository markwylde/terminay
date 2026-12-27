## Context

`terminay.ps1` defines one global function per command default (ADR-0082, ADR-0183). PowerShell collects pipeline input to such a function in `$input`; nothing reaches the application unless the function pipes it on.

## Goals / Non-Goals

**Goals:** piped input reaches the application; unpiped calls keep the console, which an interactive TUI needs.

**Non-Goals:** preserving raw bytes between two native programs. PowerShell hands a function its pipeline input as objects, so the application receives text encoded by `$OutputEncoding`.

## Decisions

Branch on `$MyInvocation.ExpectingInput`: `$input | & $application @flags @args` when true, the plain call otherwise. Always piping `$input` was rejected: it would replace the console with an empty pipe and break the TUI. A `process` block with a steppable pipeline was rejected as far more code for a script that only needs to forward a prompt.

The boundary of ADR-0082 holds: `terminay.ps1` stays fixed code fed only by data, and piped input is never evaluated.

## Risks / Trade-offs

- [Input is collected before the application starts, so an endless producer never starts it] → accepted for prompt-sized input; a steppable pipeline would stream but is much more script for a rare case.
- [PowerShell 7.4+ keeps raw bytes between two native programs, but not through a function] → the Non-Goal above.
- [Windows PowerShell 5.1 is not run here] → `$MyInvocation.ExpectingInput` and `$input` exist there, and are not exercised.
- [The function is a closure, so it encodes with the global `$OutputEncoding`, not one set only in a calling script's scope] → accepted; a value set globally, as in a profile, applies.
- [CI has no `pwsh`, so the runtime test skips there] → a script-text assertion runs everywhere.
