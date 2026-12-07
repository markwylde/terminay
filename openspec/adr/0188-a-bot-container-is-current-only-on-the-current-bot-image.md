# ADR-0188: A bot container is current only on the current bot image

Status: accepted, supersedes ADR-0131
Date: 2026-12-07
Supersedes: ADR-0131

## Context

ADR-0131 updates an idle bot's out-of-date container before its next run. Its point 4 judges a container current from the image fingerprint, which covers only the built inputs. Settings › Bots now offers Rebuild image, which builds `terminay-bot:local` from scratch, without the layer cache and with a fresh base image. That refreshes the base system and anything not pinned by version. Agent CLIs are pinned, and a version bump already changes the fingerprint. A clean rebuild of an unchanged plan keeps the same fingerprint, so under ADR-0131 no existing container would ever take it, and the rebuild would reach only bots created afterwards.

Every other commitment of ADR-0131 is unchanged and restated below, so that this record stands alone.

## Decision

1. **Update before a run, while idle.** When a session is prepared and the bot's running container is out of date, the server builds the current image if needed. It then recreates the container before the run, but only when that session is the bot's only running one and no shell or desktop is open. The view-only desktop preview beside Chat does not count, since most runs start from Chat. The home is kept. The session being prepared is neither stopped nor asked to confirm.
2. **Build before removing.** The working container is removed only after the replacement image has built. If the build fails, the run proceeds on the old container.
3. **Never under the user.** Starting a running bot, and any run while a shell, desktop or other run is active, keep the existing container. The user can apply the update at any time with **Update now**, the confirmed Recreate. Restart stops the container first, and a stopped out-of-date container is always recreated on start, so Restart applies the update too.
4. **Out of date means different inputs, a different image or a different AppArmor choice.** A container is out of date when its `terminay.fingerprint` label differs from the current plan's fingerprint, when its image ID differs from the current ID of `terminay-bot:local` (compared without an optional `sha256:` prefix), or when its AppArmor choice differs from the one a new container would get. The fingerprint covers the seccomp profile, the Dockerfile, its `.dockerignore`, the context paths its COPY and ADD instructions read (contents and executable bit), the agent installs, the agent ids, and the uid and gid. A COPY or ADD source that cannot be resolved to literal context paths fails the plan. Other files beside the Dockerfile are not hashed. An image ID or AppArmor choice that cannot be determined, including while no image exists, never makes a container out of date.
5. **Any recreation applies current settings.** A recreated container always gets the bot's current resource limits, so an update also applies a pending limits change. A limits change on its own still waits for a recreate the user chooses.
6. **The notice belongs to the bot.** Whether an update is ready is read from the bot's own container, never from the shared image's state.

## Rejected alternatives

- **Salt the fingerprint with a rebuild counter.** That would keep currency on one label, but the fingerprint would no longer describe the built inputs, and the counter would need its own persistence.
- **Recreate every bot when a clean rebuild finishes.** That would end desktop applications between runs, which ADR-0131 rejected for the same reason.
- **Recreate idle bots as soon as the image is rebuilt, or keep updates manual.** Both were rejected by ADR-0131 for reasons that still hold.

## Consequences

- A clean rebuild reaches every bot through the normal idle update.
- A cached rebuild of an unchanged plan usually reproduces the same image ID, so it does not cause recreations.
- When this ships, containers whose image ID differs from the current image are updated once, through the normal idle path.
