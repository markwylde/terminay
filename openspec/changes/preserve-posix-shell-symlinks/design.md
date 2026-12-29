## Context

The server probes shell paths for executability and resolves them to canonical
paths. The discovery service uses that result as both the catalogue identity and
the executable passed to the launcher. On POSIX, the executable name can select
a shell mode, as with Bash invoked as `rbash`.

## Goals / Non-Goals

Preserve absolute POSIX invocation paths through discovery and launch. Keep the
existing discovery order and macOS System default login policy. Changes to PATH
lookup, Windows and WSL resolution, shell integration and path quoting are
outside this change's scope.

## Decisions

- Keep the host probe authoritative for availability and canonical identity.
  Reuse its result for deduplication and existing discovered profile IDs. Build
  the POSIX launch target using the selected absolute path and derive the
  discovered profile's label from that path. Returning only the original path
  from the probe would lose canonical deduplication and stable IDs.
- Reprobe a selected executable just before launch. For an absolute POSIX
  profile path, use the validated spelling for execution, including when a
  discovered profile is selected or copied. POSIX discovery already requires
  absolute paths, so the host probe can retain its canonical-path contract.
  Availability and launch stay inside the privileged server boundary under
  ADR-0017.
- Use the probed shell family for System default startup arguments, including
  login on macOS. The selected path supplies the executable name. Using only
  the alias basename for startup flags could reject a symlink to a known shell.
  Explicit profiles recognize the `rbash` invocation as part of the Bash family
  for Login and Non-login modes, including when a user copies it from discovery.

## Risks / Trade-offs

- The launch path can name a symlink, so the filesystem determines its target
  at execution. Keep launch-time availability checks and pass the path directly
  as the executable with an argument array.
- A shell that chooses its behaviour by name now receives that name. Test
  restricted mode with a temporary `rbash` symlink and check that discovery
  retains only the highest-priority Bash alias.
- A single discovered profile represents all aliases of a binary, even if
  different names select different modes. Its opaque ID follows the canonical
  path and its name follows the selected alias.
- Shell integration and path quoting use the invocation name under ADR-0082
  and ADR-0190. This lets `rbash` use its native startup without Bash's
  integration script, and inserted paths use the POSIX quoting default.
