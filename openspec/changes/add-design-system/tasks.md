## 1. Package

- [x] 1.1 Workspace, build, aliases, Docker manifests and boundary rule. Verified by `npm run check:boundaries`, the workspace build and the container contract tests.
- [x] 1.2 Tokens and formatters. Verified by unit tests for every size, age, coming time and duration in the spec, and a contrast test over the tokens.

## 2. Components

- [x] 2.1 Root, page, headers, places, list and detail, sections, rows, columns, filters, states. Verified by the ruler test.
- [x] 2.2 Buttons, fields, choices, switches, search, menus, sheets, confirmation, toasts. Verified by keyboard, focus and Escape tests in a browser.
- [x] 2.3 Status, avatar, tree, code, log, diff, table, chat, composer, splits, key strip and lost-connection strip. Verified by the ruler test and kitchen sink entries.

## 3. Kitchen sink

- [x] 3.1 `npm run design-system` with every component, width, touch and rulers. Verified by a test that every exported component has an entry.
- [x] 3.2 Ruler, size and overlay tests at 320 to 1440px, touch and mouse. Verified by the spec passing through `npm run test:e2e`, and failing when a part is moved by 1px.

## 4. Rules

- [x] 4.1 Rules in six files and the visual guide beside them. Verified by a test comparing numbers and titles.
- [x] 4.2 Agent skill in both skill directories. Verified by a test that the copies match and their links resolve.

## 5. Finish

- [x] 5.1 `openspec validate --all`, lint, typecheck and affected suites. Verified by a clean run.
- [ ] 5.2 Pull request with phone and desktop screenshots, and every Gitea status read back green. Verified by the commit status.
