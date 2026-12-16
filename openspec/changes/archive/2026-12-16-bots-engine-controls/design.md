## Context

`BotEngineService` (server-core) owns discovery, the pin, image status and builds. Clients reach it only through the `bots.engine.*` / `bots.image.*` operations, which require bot authority (`assertBotAuthority`). The engine socket never crosses that boundary (ADR-0092). Today `use(kind, address)` accepts only an address that `discover()` just returned. `build()` builds with the engine cache. Nothing deletes the image. A container counts as current when its `terminay.fingerprint` label and AppArmor choice match (ADR-0131), so a cache-free rebuild of an unchanged plan would never reach existing containers.

Agent CLIs are pinned to exact versions in the image plan, so a clean rebuild does not change them. It refreshes the base image, the OS packages and anything not pinned by version.

## Goals / Non-Goals

**Goals:** rebuild from scratch, show the socket in use, pin a socket the user names, and delete the image. All four go through the existing privileged operation boundary.

**Non-Goals:** remote TCP/SSH engines (still refused, ADR-0092), pruning containers, volumes or the build cache, per-bot images, changing how the daemon-side socket path is derived, and making Retry after a failed rebuild a clean build (it builds normally, and Rebuild stays available).

## Decisions

1. **Named socket: probe first, change nothing until confirmed.** New operation `bots.engine.use-socket {address, confirmed}`. The server validates the payload: a string of 1–4096 characters, no control characters, and a bare absolute path becomes `unix://…`. It checks the platform, then validates with `unixSocketPath` before any I/O. It probes on a standalone transport with a 10 s deadline on each of its requests (a new public `BotEngine.inspect(address)`), so the live driver is untouched. A probe failure is mapped to a reason code (`remote-engine`, `not-running`, `permission-denied`, `unsupported-engine-mode`, `unsupported-platform`), which the field shows in words. When another engine is pinned and `confirmed` is false, the command returns `{confirm: {kind, address}}` and changes nothing. The UI then asks with `useConfirm` and resends with `confirmed: true`. Accepting calls `engine.check(kind, true, details.pin, trial)`. A trial check that fails throws before it closes the live driver, marks the engine unavailable or emits anything, so the engine in use and its bots' sessions are untouched. The service re-checks that no build or delete started while the socket answered, and a switch to another engine forgets the old engine's image state, including a failure. `discover()` also probes the pinned address when discovery did not find it, so a named pin can be recovered with Use this engine.
   *Boundary:* untrusted renderer input reaches the privileged engine transport. The server alone decides what to contact, refuses non-Unix addresses before connecting, and returns only a reason code and the engine kind, never engine responses. *Alternative:* the client asks before sending. Rejected because it would ask before the server knows what is listening there.
2. **Clean rebuild = `nocache` + `pull`, 30-minute deadline.** `bots.image.build {clean?: boolean}`. `buildBotImage(…, {clean})` adds `--no-cache --pull`, which the socket driver maps onto the `/build` query (`nocache=1&pull=1`) with a 30-minute deadline instead of 15, and the client allows 31 minutes. A clean request while any build runs is refused rather than joining it. The temporary-tag-then-retag flow is unchanged, so a failed rebuild keeps the old image.
   *Boundary:* privileged engine build, triggered only through a bot-authority command.
3. **Containers are current only on the current image ID** (ADR-0188). The image service records `Id` from inspecting `terminay-bot:local`, and the environment hooks gain `currentImageId()`. `botContainerCurrent(container, fingerprint, appArmor, imageId)` compares `container.Image` with that ID, stripping an optional `sha256:` prefix from both. An undefined ID (unknown, or no image) never makes a container out of date. All four call sites pass it, and `EngineResource` declares `Image?: string`.
   *Boundary:* none new. It stays inside the server's environment service.
4. **Delete image: non-forced, refused while any bot container exists.** New operation `bots.image.remove`. It is refused during a build. It is also refused when `container ls -a`, filtered to this server's bot labels and excluding helpers (`terminay.role=helper` and `terminay.helper`), finds any container. It then sends `DELETE /images/terminay-bot:local` without `force`, so a container created in the meantime makes the engine refuse with a conflict, which is reported as the same refusal. (A forced delete on Podman removes the containers that use the image.) While the delete runs it holds the build slot, so a build cannot start under it. Afterwards the image is `missing` and the build tracker drops a completed build's record, so no ready notice survives. `ensureImage` rebuilds on the next start.
   *Boundary:* privileged engine resource removal, through a bot-authority command, limited to one fixed tag.
5. **UI.** `EngineSummary` (full, not `compact`) adds a Socket row, plus Rebuild image (outlined) and Delete image (danger), both behind `useConfirm`. Use another socket (outlined) opens an inline `CardPart` inside the same `Form card` with a mono `Field`, its refusal shown as the field's `error` (rule 43), and Cancel and Use this socket buttons. It is inline rather than a popup, so no anchoring is needed (rule 27). The verbs follow rule 46: Delete image, because the image is gone. The full summary stays visible when the image's last build failed. It still hides while a build runs, when the build banner owns the space. `compact` (`BotRecovery`) is unchanged.
   *Boundary:* renderer only. All engine access goes through `BotEngineClient` (client-core).

## Risks / Trade-offs

- [The first status after this ships may mark containers on an older image ID as out of date] → They take the normal idle update from ADR-0131, and containers on the current image match.
- [Delete image is unavailable while any bot container exists] → The refusal says so. A clean rebuild covers the start-fresh case without deleting anything.
- [A named Docker socket on Linux still binds `/var/run/docker.sock` as the daemon-side path, exactly as a `DOCKER_HOST` socket does today] → Unchanged behaviour and out of scope. The Socket row shows what is pinned.
- [A named socket owned by another account's engine] → The same permission, rootless and identity-marker checks as discovery apply.

## Migration Plan

None. The pin format is unchanged, and the operations and payload fields are additive.

## Open Questions

None.
