# ADR-0196: A session owns its permission policy

Status: accepted, supersedes ADR-0005 in part
Date: 2026-12-11
Supersedes: ADR-0005-sandboxed-origin-bound-client-hosts (only its denial of microphone permission, for the main frame of a trusted Desktop application window capturing audio for dictation)

## Context

Electron grants every permission check and request on a session that has no
handler. Desktop windows of one profile share a session. Binding a server UI
window installed deny-all handlers and its release set them to `null`, so
closing Settings left every other window on that session granting camera,
microphone, geolocation and clipboard reads (issue #1012). The deny-all also
replaced the policy that lets dictation capture audio. ADR-0005 records that
server UI windows deny microphone permission; the dictation specification
requires Desktop to capture audio through the platform.

## Decision

1. Each session that runs server-provided code gets exactly one permission
   policy, installed by its first owner before that code loads. Nothing removes
   or replaces it while the application runs. A window's lifecycle (bind,
   rebind, release, close) never sets or clears permission handlers.
2. The policy decides each check and request from the requesting window and
   frame in the main process. It allows at most audio-only media capture by the
   main frame of a trusted application window, for dictation. Subframes, other
   windows, video, and every other permission are denied.
3. A session no primary window secured gets deny-all.

This refines ADR-0005's microphone denial for the dictation main frame. Every
other denial in ADR-0005 stands.

Rejected: counting a session's bindings and restoring the previous handler on
the last release. Electron offers no getter for the current handler, and any
count error reopens the grant-everything default. Rejected: deciding by
`isMainFrame` alone. Electron answers a subframe's media check as if the main
frame asked, so the requesting origin must match the main frame's too.

## Consequences

- Closing or switching any window cannot widen another window's permissions.
- App views and other iframes inside a workspace window cannot use its
  dictation allowance, whatever their `allow` attribute says.
- The first owner wins. A session bound before a primary window secures it
  stays deny-all, so dictation fails closed rather than open. Desktop secures a
  primary window before binding it.
