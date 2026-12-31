## Context

The same dialog renders above Home and projects. Its prompt and supporting text use low-opacity ink. The open `phone-review-fixes` delta describes the existing accessible close button and its Esc artwork.

## Decisions

- Use `--tds-second` for the prompt, search icon, group and result descriptions, keycaps and help. Set the placeholder opacity to one. Reduce the shortcut keycap tint on the active row to keep its secondary text readable against the highlight. Measure the actual contrast in both appearances. If the secondary token falls short, use a stronger themed token for the prompt and verify the ratio again.
- Keep one focusable close button with the existing accessible name and dismissal callback. Use two spans for the visible labels and hide them from assistive technology, which reads the button name. The coarse-pointer query shows the text label, removes the keycap styling and keyboard hints, and lets descriptions wrap. The search field can shrink within the header, and the close target uses the design system's touch size. The dialog keeps its overlay gutters and shrinks with the viewport. The repository width check verifies that the change adds no caps.
- Keep the media query in the shared renderer stylesheet so Home and project Command Bars adapt together. This crosses no privileged boundary.
- Keep the close control's name and action in the phone review delta, where they are already specified. The new delta defines how the control looks for each pointer. Both deltas can be archived in either order.

## Verification

Open the Command Bar on Home in Chromium using the real appearance setting. Measure its computed placeholder colour after compositing against the rendered search surface. At 390 px, check the label, hit target, absence of keyboard hints and description geometry before tapping Close. Repeat the hint checks with touch at 1120 px and mouse at 390 px. Exercise the arrow keys, Escape and Enter for both pointer types. Capture both pointer configurations in both appearances for the PR.
