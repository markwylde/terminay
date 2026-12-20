## Context

`renderDictationMicrophoneControl` in `SettingsWindow.tsx` passes every message to `Choice` as `error`, including "has not been granted yet". `Choice` then draws `.tds-msg` in the error colour, sets `aria-invalid`, which draws the red border, and gives the note `role="alert"`. `Choice` has only `off?: boolean`, so a screen has nowhere to put a reason except `help` or `error`. `SwitchRow` already takes `off` as a reason string and shows it at normal contrast. The two buttons are a separate `Actions` row in the card.

## Goals / Non-Goals

**Goals:**
- A shared way for a choice to be off with a reason and a fix, used by the Microphone setting.
- Every state of microphone access on that row follows rule 9.

**Non-Goals:**
- Changing when permission is asked for, the host's media permission policy (ADR-0196), or dictation capture.
- Reading the platform's permission state ahead of a press.
- Restyling real errors on fields.

## Decisions

- **`Choice.off` takes `boolean | string`.** A string is why it cannot be used, as `SwitchRow.off` already is. A reason replaces the help and wins over `error`: a value nobody can change is not invalid. `true` stays for a short wait with no reason and keeps its help or error. An empty string is not off. `aria-disabled` is always `true` or absent, never the reason. A `bare` choice shows no note, so its row says why, as before. Alternative: a `tone` on the error. Rejected: it keeps the error semantics (`role="alert"`, `aria-invalid`) that cause the bug.
- **The note takes one `action`** (`{ label, onClick, busy }`), drawn as the quiet button `retry` already uses, beside the help, the reason or the error. `retry` is the same button saying "Try again"; given both, `action` is shown. With no words there is no note and no action. `aria-describedby` points at the words alone, so neither button's name is read as part of the description.
- **The reason keeps the help's colour** (`--tds-second`, the colour of a switch row's reason). No token or colour is added.
- **Words with an action beside them are a polite `status`.** Pressing the action changes them, and help and reason share one element, so the region stays mounted from "not granted" to allowed. Notes without an action are not live.
- **A pure model decides the row.** `microphoneAccess.ts` maps a failure to an access state and a state to its words. `NotAllowedError` and `SecurityError` are blocked, `NotFoundError` is missing, `NotReadableError` is in use, anything else failed. A page without `getUserMedia` or `enumerateDevices` is unreachable and offers no Allow access.
- **A name proves access.** Browsers list unnamed microphones before access, so the model reads the platform's own names, before "Microphone 1" is filled in.
- **Refresh appears only with access.** Without access a refresh cannot list anything, and Allow access looks again itself.
- **Looking again never switches the row off.** The choice is off only for a reason. The action is busy while it looks, which also stops a second press. Access is set once per look, after listing. Settings looks by itself once, when it opens, and not again when the server changes: microphones belong to the device. So looks never overlap, and a pending permission prompt is never overtaken. A look that asks nothing keeps what was known if nothing is listed, and means access was taken away if microphones are listed without names.
- **With access and nothing connected** the help says so beside Refresh. A saved microphone that is gone stays an error on a usable choice, with Refresh beside it.
- **A saved microphone is never shown as System default while the row is off.** Nothing can name it without access, so the box says "Saved microphone".
- **The host's policy is left alone.** The security boundary here is ADR-0196: a Desktop session gives audio to application windows only, so Settings is refused. The blocked reason therefore does not promise that a system setting fixes it, and says dictation asks for access itself.

## Risks / Trade-offs

- [A long reason and the action share one narrow column] → The note wraps, so the action drops below the words on a phone and stays inside the same note.
- [Access revoked while Settings is open] → The row says it is allowed until Refresh is pressed or Settings is reopened. Dictation itself reports a denied microphone when it starts.
