## 1. Renderer

- [x] 1.1 `FolderDeleteDialog`: replace the panels `Choice` with a `SwitchRow` labelled "Close all <n> terminals too" / "Close its terminal too", off by default, mapping to the same `'move' | 'close'` answer; the running note shows as its detail while on
- [x] 1.2 Design system: a switch row in a question's control lines up with the question's text

## 2. Tests

- [x] 2.1 `e2e/support/folders.ts` helpers drive the switch; `linked-folders.spec.ts` uses them
- [x] 2.2 `folder-delete-dialog-visual.spec.ts` checks the switch lines up with the title at phone and desktop widths
- [x] 2.3 Remove `dropdown-in-dialog.spec.ts`, whose subject is gone

## 3. Verification

- [x] 3.1 `npx tsc --noEmit`, `npm run lint`, `npm run check:ui`, `openspec validate --all` pass
- [x] 3.2 `npm run test:e2e` on the folder delete specs passes
- [ ] 3.3 Every Gitea commit status on the pull request head SHA is `success` or `skipped`
