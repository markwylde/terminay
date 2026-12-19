# Reproduction

`npm run test:e2e -- e2e/notification-rows.spec.ts` on unchanged product code: 4 failed, 0 passed.

Run on 2026-12-19 through the Docker runner. The image was another branch's build of unchanged code with this spec and its fixture added; all 1,426 product, package and test-support source files in it were identical to this worktree's. A fresh build of this branch had hit its own five-minute bundling limit while the host was overloaded.

No row on any surface was drawn by a shared component or carried a category icon. Row heights in pixels:

```
  1) e2e/notification-rows.spec.ts:39:2 › every notification in the header list is one shared row of one size with a category icon 
    Error: heights: New message#1332: PR #13=122 | Agent is waiting for you=71 | Agent is blockedUpgrade =71 | Deploy finishedapi is li=138 | Terminal needs attention=71 | Agent finishedTerminay b=71 | Command finishednpm test=71 | Studio could not be upgr=71 | Studio is now on 2.15.0.=71 | File savedxclio-rack-3d.=106
    Expected: 1
    Received: 4
    Error: rows not drawn by the shared component
    Error: rows with no category icon
  2) e2e/notification-rows.spec.ts:39:2 › every notification in the phone sheet is one shared row of one size with a category icon 
    Error: heights: New message#1332: PR #13=119 | Agent is waiting for you=68 | Agent is blockedUpgrade =68 | Deploy finishedapi is li=119 | Terminal needs attention=68 | Agent finishedTerminay b=68 | Command finishednpm test=68 | Studio could not be upgr=68 | Studio is now on 2.15.0.=68 | File savedxclio-rack-3d.=103
    Expected: 1
    Received: 3
    Error: rows not drawn by the shared component
    Error: rows with no category icon
  3) e2e/notification-rows.spec.ts:39:2 › every notification in the Home widget is one shared row of one size with a category icon 
    Error: rows not drawn by the shared component
    Error: rows with no category icon
  4) e2e/notification-rows.spec.ts:39:2 › every notification in the Home widget, the rest is one shared row of one size with a category icon 
    Error: heights: Agent finishedterminay ›=52 | Command finishedterminay=52 | Studio could not be upgr=52 | Studio is now on 2.15.0.=52 | File savedxclio-rack-3d.=64
    Expected: 1
    Received: 2
    Error: rows not drawn by the shared component
    Error: rows with no category icon
```

## After the change

`npm run test:e2e -- e2e/notification-rows.spec.ts e2e/design-system.spec.ts e2e/compact-notifications.spec.ts` in Docker: exit 0. The same four tests pass. Every row is 52px with a mouse on all three surfaces, and 60px for touch on the phone sheet.

After the review fixes, and merged with main, the notification tests of those three specs and of the bots, server-upgrade, terminal-signals and terminal specs ran in Docker: 51 passed, exit 0.
