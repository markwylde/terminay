## 1. Extension API and registry

- [ ] 1.1 Add `commandEnvironment` to the resolution and its validation; bump the API to 3.11; tests
- [ ] 1.2 Carry it through the registry and the `TERMINAY_COMMAND_DEFAULTS` encoding; tests

## 2. Shells and launchers

- [ ] 2.1 Apply it in the bash, zsh, fish and PowerShell functions; tests in real shells
- [ ] 2.2 Apply it to a terminal created for a launcher; tests

## 3. Codex

- [ ] 3.1 Report it from the Codex command default; replace the reproduction test with one through the default and an integrated shell, tagged `@covers`
- [ ] 3.2 Check with the installed Codex that a selection sends OSC 52
