## 1. Reproduce the registry command failures

- [x] 1.1 Run automated command regressions on unchanged code. Record the
  uninstall rejection and the failed runtime states for disabled update,
  rollback, and override removal. Keep those tests and the passing enabled
  override test in the change.

## 2. Reconcile the host with the committed registry

- [x] 2.1 After removal commits, stop the host if the record is gone. Keep
  automated tests for an already stopped host, a lingering host, and a
  rejected host stop. Assert commit order, the returned list and revision
  event on success, and the preserved removal after a shutdown error.
- [x] 2.2 Gate live activation on an enabled record and clear stale runtime
  failures when a disabled slot change succeeds. Keep automated tests for
  disabled update, rollback, and override removal. Assert the stopped state,
  selected version, cleared failure, published registry revision, and fresh
  list result. Verify that a disabled update with a failing candidate probe
  still fails and leaves the existing selection intact.
- [x] 2.3 Preserve enabled host behavior. Keep automated coverage of the
  outgoing override host stopping, the bundled slot starting, and an enabled
  bundled slot whose live activation fails. Run the existing enabled update
  and rollback tests and the installer test for active-use deferral.

## 3. Verify the change

- [x] 3.1 Rerun the original regression commands and run the extension
  operations, update probe, installer, and built-in installer test files.
- [x] 3.2 Validate all active OpenSpec entries and check the requirement
  coverage tags on the permanent tests.
