## 1. Reproduction

- [x] 1.1 Add a Docker Electron regression that opens an app window and finds its dock badge, then fails on the missing badge on the owning sidebar row with product code unchanged.

## 2. Sidebar badge

- [x] 2.1 Render the existing app-window badge in terminal rows using the row's server and session IDs. Verify that only the owning row shows the badge and exposes its accessible label.
- [x] 2.2 Run the regression after the fix. Verify matching dock and sidebar labels, count changes from one to two and back, the unseen state clearing on activation, and both badges disappearing on the last close.

## 3. Visual verification

- [x] 3.1 Check the badge on active and inactive sidebar rows in Light and Dark. Verify that a long title truncates without clipping the badge. Capture screenshots for the pull request.
