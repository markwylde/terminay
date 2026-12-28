## Context

`refreshImage` keeps the state "failed" across inspections so the failure stays visible. `ensureImage` builds for any state other than "current", so that reporting state also decides whether a start needs a build.

## Goals / Non-Goals

**Goals:** starts use an image with the current fingerprint; the failure stays visible.

**Non-Goals:** changing the reported image state, the engine banner, or what agent listings show while the last build is failed.

## Decisions

`ensureImage` returns without building when the state is "failed" and the inspected image's fingerprint equals the plan's. Clearing the state to "current" instead would hide the failure. When a build it started or joined fails, it inspects the engine directly and applies the same fingerprint test, leaving the reported failure untouched. While a build runs it joins it rather than trusting the last state. Before each look at the image it waits for a delete already running.

A failed build never moves the `terminay-bot:local` tag (tagging is the last step of a build), so the inspected image is one that built successfully. With no image, or one with another fingerprint, a start still builds.

No security or architectural boundary is crossed: the server already owns the image, and a matching fingerprint means the same inputs it would build from.

## Risks / Trade-offs

A user who ran a clean rebuild to refresh unpinned packages keeps the older ones until a rebuild succeeds. The failure stays shown, and the specification already says bots keep running on the previous image.

Agent listings still say "not in the bot image" while the last build is failed, as they do today.
