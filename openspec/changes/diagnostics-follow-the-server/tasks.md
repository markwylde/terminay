## 1. Server

- [x] 1.1 Add the setting, the `server-diagnostics.v1` capability and the report parser. Verified by protocol and settings tests.
- [x] 1.2 Add the bounded log, the service and its composition for standalone and Local. Verified by server-core tests for default off, bounds, flood, free text and write failure.

## 2. Desktop

- [x] 2.1 Drive the collector from Local's setting and the windows' reports; remove the old preference. Verified by the diagnostics script tests.

## 3. Workspace

- [x] 3.1 Move the Diagnostics category to each server. Verified by the settings places tests.
- [x] 3.2 Report layout from browser hosts, and report the windows' switch to Desktop. Verified by unit tests for on, off, typing and coalescing.

## 4. Web manager (terminay.com)

- [x] 4.1 Fill the page unless text is being edited. Verified by manager host tests.
- [x] 4.2 Answer layout requests. Verified by framed protocol tests.

## 5. Checks

- [x] 5.1 `openspec validate --all`, spec coverage, lint, typecheck and affected suites pass. Verified by their output.
- [ ] 5.2 Every pull-request status is `success` or `skipped` in both repositories. Verified by reading them back.
- [ ] 5.3 On the reporter's iPhone, an upgrade with diagnostics on leaves a readable layout record. Verified by the owner.
