## Context

The relay (`RfbClientFilter.admitResize`) clamps a viewer's `SetDesktopSize` to 3840 by 2160 and to at least 1 by 1. TigerVNC's RandR minimum is 32 by 32. Asked for less, it disables the output, fails to resize the screen, and leaves the output disconnected. `display.log` on the reporter's host records `Failed to resize screen to 1x1` five times.

`xfsettingsd` compares outputs on every screen change. When one appears it reads `/Notify` in the `displays` channel, whose default (1) runs `xfce4-display-settings`. The Display window writes that value to the user's own settings whenever it is open.

Resizing between real sizes, reconnecting, and typing were each tried on a real display and do not open the window. Bot desktops are never resized by a viewer, but run the same session script, so anything else that makes the output come and go opens the window there too.

## Goals / Non-Goals

**Goals:** the desktop keeps its output whatever size a tab reports; Display opens only when asked for.

**Non-Goals:** removing Display, or its keyboard shortcut; a minimum comfortable size. A narrow tab still gets a narrow desktop.

## Decisions

**The relay answers a request below 32 pixels either way by having the display server refuse it.** `DesktopResizeLimits` gains `minSide`, 32. For a smaller request the relay sends `SetDesktopSize` naming one screen of 0 by 0. The display server replies "invalid screen layout" (status 3), keeps the output connected and changes nothing. 32 by 32 is accepted and 31 by 32 drops the output.

- Dropping the request would leave noVNC waiting: it holds back every later resize until the last is answered.
- Clamping to 32 by 32 would shrink the desktop, and every window on it, each time a tab is hidden.

A refused request changes nothing, so it is sent at once and does not count toward the rate limit or replace a real size waiting under it.

*Boundary:* the relay's allowlist. Clients are untrusted there, so the bound cannot rest on the viewer.

**The viewer does not ask for such a size.** noVNC asks again after a request that succeeded, but not after one refused, so a tab that reopens before the refusal arrives would keep the old size. The canvas therefore turns `resizeSession` off while its layer is under 32 pixels either way and on again when it is not. Turning it on makes noVNC ask for the current size. Its observer is attached before noVNC's own, so it acts first.

A hidden viewer is parked in an element that has a size of its own, 1280 by 800, so its size alone does not say it is hidden. The canvas stops following in a layout effect, which runs before its owner parks it, and starts again in a passive effect, once it is back in its tab.

**The session's generated `displays` channel sets `/Notify` to 0 and locks it.** The property is `<property name="Notify" type="int" value="0" unlocked=";"/>` in the generated system channel (`XDG_CONFIG_DIRS`), which Xfconf honours over the value saved in the user's settings. `unlocked` lists who may change it, here nobody. Xfconf has no wildcard, so `locked="*"` would lock nothing. Without the lock, every desktop on which Display was ever opened would keep the fault. The lock covers that one property; resolution and profiles are not locked. The Display window opens normally with it.

*Boundary:* the session script is one file for both desktops (ADR-0147). The lock is a default that Terminay owns, not a security control: a program on the desktop can still open Display.

## Risks / Trade-offs

- Editing the session script changes the bot image's fingerprint, so bot images rebuild and idle bot containers are recreated once (ADR-0188).
- "When new displays are connected" in Display's Advanced tab has no effect on these desktops. They have one virtual screen and no monitor can be connected.
- A running desktop keeps its old session script until it is turned off and on. The relay's fix reaches it as soon as the server is upgraded, and removes the trigger.
