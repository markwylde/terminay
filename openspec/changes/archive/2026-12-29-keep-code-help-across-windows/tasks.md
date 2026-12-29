## 1. Track document holders

- [x] 1.1 Pass the authenticated connection identity and command signal into document operations. Verify a non-holder close cannot release another connection's reference.
- [x] 1.2 Track holders per session and path, and serialize document mutations. Verify that hover still works after the first close, repeated opens take one hold, a successful change establishes a hold, a failed update preserves existing ownership, and the final explicit close reaches the provider and permits idle reaping.

## 2. Release holders on disconnect

- [x] 2.1 Release a connection's holders through server composition teardown. Verify disconnect releases exclusive documents in each session, retains shared documents, and still permits idle reaping if the provider rejects a close.
- [x] 2.2 Cover close and disconnect during an in-flight update, and disconnect during session startup. Verify that queued releases cannot leave a document held by a dead connection and an aborted startup request leaves the session eligible for idle reaping.

## 3. Verify

- [x] 3.1 Run the language service regressions, scoped lint and typecheck, OpenSpec validation, and spec coverage. Record the original failing regression and the passing rerun in the pull request.
