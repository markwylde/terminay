## 1. Reproduction and design

- [x] 1.1 Run the workspace contrast test in Docker against unchanged product code and record the Playwright contrast failures in the design.
- [x] 1.2 Show the before-and-after mockup and record Mark's stronger foreground choice in `design.md`.
- [x] 1.3 Record Mark's approval of the revised UI approach in `design.md` before applying the change.

## 2. Implementation and verification

- [x] 2.1 Update the tab styles and theme tokens. Verify the regression passes for settled Light and during the change to Light. Align Rule 51 and its visual guide with the appearance-driven foreground and verify both through the design-system checks.
- [x] 2.2 Cover active and inactive project and panel labels and close controls, inherited and custom tints including a dark accent, hovered tabs, and the selected fill and weight. Sample the tab fills and close controls during the switch. Exercise a workspace opening in Light and a System switch to Light. Verify selection and contrast in the Dark reference state and tag the tests with `// @covers workspace-and-project-tabs: Readable tabs in Light appearance`.
- [x] 2.3 Verify the workspace at 960px with a mouse and at 390px with touch. Capture the light and dark wide tab strips for the pull request. Verify the compact breadcrumb retains contrast on hover with a dark accent and that its switcher opens on touch.
- [x] 2.4 Sync the delta to the main workspace spec in this worktree. Run `openspec validate --all`, `node scripts/spec-coverage.mjs`, `npm run lint`, `npm run check:ui`, the production build's `tsc` check, the design-system checks, and the Docker workspace contrast test.
- [x] 2.5 Prepare the pull request evidence with the before and after Docker results under Reproduction and the captured screenshots.
