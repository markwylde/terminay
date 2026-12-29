## Context

In the unchanged Docker E2E run, the 320 px actions wrapped onto extra rows. At 390 px the title had zero visible width and a touch at the alert center hit Filter. Both alerts were about 19 px high. Mark Wylde’s mockups show the same title, count and tinted alert on each device and use New bot and More icons on the phone.

## Goals

Match the mockups in the kitchen sink and give the shared collection alert the design system’s pointer-sized target. Keep the collection’s commands available by keyboard and touch.

## Decisions

- Use the Page’s 600 px threshold to select the demo action layout from a child inside Page. The title currently shrinks to zero because the note takes its intrinsic width while the heading can shrink and the actions take the remaining space. Give the compact header two icons and keep the title and count beside the alert. This applies rule 15 and leaves space for the title at both reported widths.
- Use the tokenized collection alert with the pointer target minimum. Give the alert room for its text to grow and use the existing error-text color with a subtle fill that meets 4.5:1 in both themes. Retain the middot between the count and alert as shown in both mockups.
- Use an anchored, titled Popup for More. A narrow window uses the shared sheet with Close, keyboard handling and focus return. A narrow pane in a wide window uses a joined popup. Reuse the collection’s search, filter and display state. Keep the Search shortcut active from the page when More is closed and focus the search input when Search opens.
- Use one overlay with More as the anchor. The More list shows Search, Filter and Display. Selecting Filter or Display replaces the list with the corresponding panel. The Sort choices replace Display on a narrow page. Reuse the existing Filter and Display components with a supplied anchor. This retains the grouped commands in a short list.
- Keep the decision within the design system UI and demo. Collection state is presentation state.

## Risks / Trade-offs

Check touch at 600 px with an active Filter badge and enlarged text because wide actions take more space. Exercise focus when opening Search and when dismissing More. Verify the shared target in its existing consumers and run the edge checks.

## Migration Plan

The CSS and example ship together with the design system.

## Open Questions

None. The command list uses one phone sheet at a time.
