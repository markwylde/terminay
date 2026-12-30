## 1. Request accounting

- [x] 1.1 Release the reservation for a validated cancellation on the originating relay connection. Confirm release follows SDK cancellation and compare the reservation identity before deleting it.
- [x] 1.2 Run the in-memory regression before and after the fix. Observe the SDK abort and use the duplicate-ID check to verify that only the target reservation is released. Check that malformed and non-matching notifications retain live reservations.

## 2. Verification

- [x] 2.1 Sync the requirement immediately before Bot execution capability revocation. Run the targeted server typecheck, lint, OpenSpec validation and spec coverage check.
