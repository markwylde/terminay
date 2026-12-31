## Context

Desktop and browser use the same Settings shortcut rows. While a row is listening, Settings captures keydown events until Escape or a valid binding. The second press currently sets the same state again.

## Goals / Non-Goals

**Goals:** Follow the #1754 recording-row mockups, make cancellation available to touch, and release key capture on cancellation.

**Non-Goals:** Changing valid shortcuts, persistence, or host responsibilities.

## Decisions

- Use the design-system row highlight and keep the same quiet Button mounted as its verb changes between Record and Cancel. The recording detail takes the place of the usual description or conflict text. The row hides its binding and More while listening.
- Select the instruction by primary pointer type, so a narrow mouse window and a wide touch window still get the appropriate copy. The row fills its pane and uses the design-system theme and pointer sizing.
- Share cancellation between the button and Escape. Clear the renderer's listening state so the existing effect removes its capture listener. Focus the same button and leave settings writes to the valid-shortcut path. While capture is active, Enter and Space follow the usual shortcut validation. The capture handler prevents the browser's keyboard click, and Escape is the keyboard cancellation action.

## Risks / Trade-offs

- A row may look idle while a listener still captures keys. The touch regression verifies normal Tab navigation after cancellation as well as the row, binding and focus.
