## 1. Reproduce

- [x] 1.1 Add a `node --test` case to `apps/terminay-cli/test/install.test.mjs` that installs an archive, activates it, installs the same archive again and asserts the active directory's and launcher's inodes are unchanged. Build with `npm run build` in `apps/terminay-cli`, run it with `node --test --test-force-exit --test-timeout=120000` on unchanged code, and record that it fails. Verified by the recorded failing output (inode 22743431 → 22743441).

## 2. Fix

- [x] 2.1 In `installArchive`, keep an existing version directory that is a real `0755` directory whose tree matches the fresh unpack entry for entry (no links, no unlisted entry, at least its read/execute bits, no group/other write or special bits), with a byte-identical manifest and validating files; return it and discard the unpacked copy. Verified by 1.1 passing.
- [x] 2.2 Otherwise `chmod` the unpacked copy, rename any existing entry into the staging directory as `<root>.displaced`, rename the verified copy into place, and restore the displaced copy if that fails. If the restore fails too, keep the staging directory, drop the unpacked copy, and report both reasons and the displaced path. Drop the `rm -r` of the version directory. Add the optional `rename` test seam. Verified by the section 3 tests and the existing install tests passing.

## 3. Tests

- [x] 3.1 Inactive matching version is kept with the same inode and `current` unchanged.
- [x] 3.2 A damaged file is repaired, validates, and leaves no other entry under `versions/`.
- [x] 3.3 A lost execute bit, a group/world-writable or setuid file, and a file or directory the service account can no longer read each make the copy replaced.
- [x] 3.4 An intact copy whose manifest differs from the archive's is replaced.
- [x] 3.5 An unlisted file, an extra empty directory, a link inside the tree, a link at `versions/<name>`, and a wrong version-directory mode each make the copy replaced; the link's target is left alone.
- [x] 3.6 A failing move-aside leaves the copy in place and no staging debris; a failing move-in restores the displaced copy; a failing restore keeps the displaced copy and names its path and both reasons.
- [x] 3.7 Tag each with `// @covers daemon-cli: Installing a version already present never deletes it in place`. Verified by all passing under the bounded `node --test` command.

## 4. Spec sync and checks

- [x] 4.1 Add the requirement to `openspec/specs/daemon-cli/spec.md` in this pull request. Verified by `node scripts/spec-coverage.mjs` passing.
- [x] 4.2 `npm run lint`, `npm run typecheck --workspace terminay`, the full CLI test suite (bounded), `openspec validate install-keeps-active-release --strict`, `openspec validate --specs`, and `openspec validate --all` reporting no failure in this change or `daemon-cli`. Verified by each passing.
