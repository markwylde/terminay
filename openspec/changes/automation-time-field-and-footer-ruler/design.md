## Context

**At** is the shared `Field` with `type="time"`. Chromium draws that control in the browser's own locale and ignores the page's `lang`, so an en-US device gets a 12-hour clock with an AM/PM part, and no attribute or style changes it. Everything else on the screen writes times with `formatWhen` and the cron description, which are 24-hour.

`.automation-editor__foot` pads its sides by `--tds-g`, and the shared `Actions` inside it pads by `--tds-g` again: 48px rather than 24px from 600px, 32px rather than 16px below it.

## Goals / Non-Goals

**Goals:** one way to write a time in the editor; buttons on the ruler at every width.

**Non-Goals:** the bot trigger editor's date-and-time field, which is a different control; times elsewhere in the app; any change to the cron model.

## Decisions

- **A text field, not a native time input.** **At** stays the shared `Field`, as text with a numeric keypad (`inputMode="numeric"`). Alternatives: `lang="en-GB"` on the input, which Chromium ignores; and two `Choice`s for hour and minute, which take more presses and put 60 options in a menu. The native clock picker is lost; typing is quicker than it.
- **A pure parser in `automationsModel.ts`.** It takes `H:MM`, `HH:MM`, `HMM` and `HHMM` from 00:00 to 23:59, ignoring spaces around them, and nothing else. Minutes always have two digits, so `9:5` is refused rather than guessed at. Phone number pads often have no colon, so digits alone must work.
- **What is typed lives in the form while it is not yet tidy.** `AutomationForm` gains an optional `timeText`. A valid time updates the cron at once, so the preview follows typing. Leaving the field drops `timeText` when it is valid, which shows the schedule's own `HH:MM`, and shows the reason when it is not. Choosing another preset or editing the cron expression drops it too, as the schedule then comes from there. Changing the day of a weekly schedule keeps it, as the time is still asked for. Being in the form, it is what `formToDraft` checks. The editor's unsaved-edits comparison leaves it out while it is a valid time, since the cron then says the same thing: typing `09:00` over `09:00` is no edit.
- **`formToDraft` refuses it on the `time` field.** This uses the path the other fields use: the reason shows on the field, which takes focus. It is checked first, because **When** is the first card with a refusal. It is checked only while the trigger is a schedule whose preset has a time of day, so Save never refuses a field that is not on the page. Saving the last good time instead would run the automation at a time the person did not see.
- **The field's reason comes from its text, not only from `wrong`.** `wrong` is cleared by any edit. The reason shows when the text is not a time and the field has been left or Save has refused it, so editing another field does not hide it. The cron expression keeps the last valid schedule.
- **Next runs is blank, not gone, while the text is not a time.** Its lines are hidden from the moment the text stops being a time, so a run at the old time is never shown, and they keep their space. Removing them on leaving the field would move everything below between the press and the release of the click that left it, and the click would miss.
- **What the native control gave is replaced.** The field has a `09:00` placeholder, no autocomplete or spell check, and `data-terminay-automation-field="time"`, which Save uses to move focus. The reason reads "Write the time as hours and minutes, such as 09:00."
- **The footer leaves its sides to `Actions`.** Its inline padding becomes 0 and `Actions` sets the one gutter. Overriding `Actions` in the footer would be a second place that chooses an inset.

No security or architectural boundary is crossed: this is renderer presentation, and the server still validates the cron expression.

## Risks / Trade-offs

- Typing `1545` passes through `154`, read as 01:54, so the preview changes once on the way. It settles on the last digit and nothing is saved in between. A screen reader may hear the passing time; the region is polite, so it is spoken only if the person pauses there.
- It is one field in one product screen, so it stays in the editor. A second place that needs a time should move it into the design system.
