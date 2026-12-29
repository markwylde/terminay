import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import test from "node:test";
import { mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ShellProfileDiscoveryError,
  ShellProfileDiscoveryService,
} from "../dist/shellProfiles/discovery.js";
import { createNodeShellDiscoveryHost, readBoundedEtcShells } from "../dist/shellProfiles/nodeHost.js";

function profile(overrides = {}) {
  return {
    id: "profile-a",
    name: "Development shell",
    target: { kind: "executable", executable: "/bin/zsh" },
    args: ["--no-rcs", "argument with spaces"],
    startupMode: "default",
    environment: { FEATURE_FLAG: "on", OPTIONAL_VALUE: null },
    ...overrides,
  };
}

function fixtureHost(options) {
  const canonical = new Map(options.executables ?? []);
  const probes = [];
  return {
    probes,
    host: {
      platform: options.platform,
      accountShell: options.accountShell,
      environmentShell: options.environmentShell,
      openSshDefaultShell: options.openSshDefaultShell,
      comSpec: options.comSpec,
      windowsPowerShellCandidates: options.windowsPowerShellCandidates,
      powerShell7Candidates: options.powerShell7Candidates,
      commandPromptCandidates: options.commandPromptCandidates,
      gitBashCandidates: options.gitBashCandidates,
      readEtcShells: options.etcShells === undefined ? undefined : () => options.etcShells,
      listWslDistributions: options.wsl === undefined ? undefined : () => options.wsl,
      probeExecutable(candidate) {
        probes.push(candidate);
        return canonical.get(candidate) ?? null;
      },
    },
  };
}

// @covers shell-profiles-and-terminal-launch: POSIX discovery and fallback order
test("POSIX discovery keeps the account shell spelling and deduplicates by canonical path", async () => {
  const fixture = fixtureHost({
    platform: "darwin",
    accountShell: "/usr/local/bin/zsh",
    environmentShell: "/bin/bash",
    etcShells: "# approved shells\n/bin/zsh\n/bin/bash\nrelative-shell\n/bin/missing\n",
    executables: [
      ["/usr/local/bin/zsh", "/bin/zsh"],
      ["/bin/zsh", "/bin/zsh"],
      ["/bin/bash", "/bin/bash"],
      ["/bin/sh", "/bin/sh"],
    ],
  });
  const result = await new ShellProfileDiscoveryService(fixture.host).discover();

  assert.equal(result.systemExecutable, "/usr/local/bin/zsh");
  assert.equal(result.systemProfile.id, "system");
  assert.equal(result.systemProfile.availability.available, true);
  assert.deepEqual(result.systemProfile.projectReferences, []);
  assert.equal("environment" in result.systemProfile, false);
  assert.deepEqual(result.discoveredProfiles.map((entry) => entry.target.executable), ["/usr/local/bin/zsh", "/bin/bash", "/bin/sh"]);
  assert.equal(result.discoveredProfiles[0].source, "account");
  assert.equal(new Set(result.discoveredProfiles.map((entry) => entry.id)).size, 3);
  assert.equal(fixture.probes.includes("relative-shell"), false);

  const canonicalFixture = fixtureHost({
    platform: "darwin",
    accountShell: "/bin/zsh",
    executables: [["/bin/zsh", "/bin/zsh"]],
  });
  const canonicalResult = await new ShellProfileDiscoveryService(canonicalFixture.host).discover();
  assert.equal(result.discoveredProfiles[0].id, canonicalResult.discoveredProfiles[0].id);
});

const bashExecutable = "/bin/bash";

// @covers shell-profiles-and-terminal-launch: POSIX discovery and fallback order
test("System default launches a configured rbash symlink in restricted mode and deduplicates Bash aliases", {
  skip: !existsSync(bashExecutable) && "Requires /bin/bash",
}, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "terminay-shells-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const rbash = join(directory, "rbash");
  await symlink(bashExecutable, rbash);
  const host = await createNodeShellDiscoveryHost({ SHELL: bashExecutable }, "linux");
  const service = new ShellProfileDiscoveryService({
    ...host,
    accountShell: rbash,
    readEtcShells: () => `${rbash}\n${bashExecutable}\n`,
  });
  const result = await service.discover();
  const target = await service.resolveTarget(profile({ target: { kind: "system" } }), result);
  const mode = execFileSync(target.executable, [
    "--noprofile", "--norc", "-c",
    "if shopt -q restricted_shell; then printf restricted; else printf unrestricted; fi",
  ], { cwd: directory, env: {}, encoding: "utf8", timeout: 5_000 });

  assert.equal(mode, "restricted", "System default must launch Bash under the configured rbash name");
  assert.equal(target.executable, rbash);
  const bashPath = await realpath(bashExecutable);
  const bashProfiles = [];
  for (const entry of result.discoveredProfiles) {
    if (await realpath(entry.target.executable) === bashPath) bashProfiles.push(entry);
  }
  assert.deepEqual(bashProfiles.map((entry) => [entry.source, entry.target.executable]), [["account", rbash]]);
  assert.equal(bashProfiles[0].name, "rbash");
});

test("Node host bounds /etc/shells before allocating or returning hostile file content", async () => {
  const directory = await mkdtemp(join(tmpdir(), "terminay-shells-"));
  const path = join(directory, "shells");
  try {
    await writeFile(path, `/bin/zsh\n${"x".repeat(128 * 1024)}`);
    const result = await readBoundedEtcShells(path);
    assert.ok(Buffer.byteLength(result, "utf8") <= 64 * 1024);
    assert.match(result, /^\/bin\/zsh/u);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

// @covers shell-profiles-and-terminal-launch: POSIX discovery and fallback order
test("Linux ignores a relative inherited SHELL and follows its documented fallback order", async () => {
  const fixture = fixtureHost({
    platform: "linux",
    accountShell: "/missing/account-shell",
    environmentShell: "attacker-shell",
    etcShells: "/missing/etc-shell\n",
    executables: [["/bin/bash", "/usr/bin/bash"], ["/bin/zsh", "/usr/bin/zsh"], ["/bin/sh", "/usr/bin/sh"]],
  });
  const result = await new ShellProfileDiscoveryService(fixture.host).discover();

  assert.equal(result.systemExecutable, "/bin/bash");
  assert.equal(fixture.probes.includes("attacker-shell"), false);
  assert.deepEqual(result.discoveredProfiles.map((entry) => entry.target.executable), ["/bin/bash", "/bin/zsh", "/bin/sh"]);
});

test("an unavailable POSIX host reports System default unavailable without inventing a shell", async () => {
  const fixture = fixtureHost({ platform: "darwin", environmentShell: "/missing", executables: [] });
  const result = await new ShellProfileDiscoveryService(fixture.host).discover();

  assert.equal(result.systemExecutable, null);
  assert.deepEqual(result.discoveredProfiles, []);
  assert.equal(result.systemProfile.availability.available, false);
  assert.match(result.systemProfile.availability.reason, /No usable system shell/);
});

// @covers shell-profiles-and-terminal-launch: Windows discovery and system default order
test("Windows discovers native shells, Git Bash, and structured WSL profiles without making PowerShell 7 the system default", async () => {
  const fixture = fixtureHost({
    platform: "win32",
    environmentShell: "missing-shell.exe",
    openSshDefaultShell: "missing-openssh.exe",
    comSpec: "C:\\Windows\\System32\\cmd.exe",
    windowsPowerShellCandidates: ["powershell.exe"],
    powerShell7Candidates: ["pwsh.exe"],
    commandPromptCandidates: ["cmd.exe"],
    gitBashCandidates: ["git-bash.exe"],
    wsl: ["Ubuntu 24.04", "ubuntu 24.04", "-invalid", "Debian"],
    executables: [
      ["powershell.exe", "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe"],
      ["pwsh.exe", "C:\\Program Files\\PowerShell\\7\\pwsh.exe"],
      ["C:\\Windows\\System32\\cmd.exe", "C:\\Windows\\System32\\cmd.exe"],
      ["cmd.exe", "C:\\Windows\\System32\\cmd.exe"],
      ["git-bash.exe", "C:\\Program Files\\Git\\bin\\bash.exe"],
      ["wsl.exe", "C:\\Windows\\System32\\wsl.exe"],
    ],
  });
  const service = new ShellProfileDiscoveryService(fixture.host);
  const result = await service.discover();

  assert.equal(result.systemExecutable, "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");
  assert.equal(result.discoveredProfiles.some((entry) => entry.name === "PowerShell 7"), true);
  assert.equal(result.discoveredProfiles.some((entry) => entry.source === "git-bash"), true);
  const wsl = result.discoveredProfiles.filter((entry) => entry.target.kind === "wsl");
  assert.deepEqual(wsl.map((entry) => entry.target.distribution), ["Ubuntu 24.04", "Debian"]);
  assert.equal(wsl.every((entry) => entry.target.kind === "wsl" && !("executable" in entry.target)), true);

  const resolved = await service.resolveTarget(profile({
    target: { kind: "wsl", distribution: "ubuntu 24.04", shellPath: "/bin/zsh" },
  }), result);
  assert.deepEqual(resolved, {
    kind: "wsl",
    executable: "C:\\Windows\\System32\\wsl.exe",
    distribution: "Ubuntu 24.04",
    shellPath: "/bin/zsh",
  });
});

// @covers shell-profiles-and-terminal-launch: Profiles contain no secrets or executable script
test("profile validation preserves argv and null environment values while rejecting protected and secret fields", () => {
  const fixture = fixtureHost({ platform: "darwin", executables: [["/bin/zsh", "/bin/zsh"]] });
  const service = new ShellProfileDiscoveryService(fixture.host);
  const valid = profile();
  const before = structuredClone(valid);
  assert.deepEqual(service.validate(valid), { valid: true, issues: [] });
  assert.deepEqual(valid, before);

  const invalid = service.validate(profile({
    environment: {
      TERMINAY_CONTROL_TOKEN: "must-not-appear-in-errors",
      API_TOKEN: "also-must-not-appear",
      OPTIONAL_VALUE: null,
    },
    credential: "must-not-appear",
  }));
  assert.equal(invalid.valid, false);
  assert.deepEqual(new Set(invalid.issues.map((entry) => entry.code)), new Set(["protected-environment", "secret-environment", "secret-field"]));
  assert.equal(JSON.stringify(invalid).includes("must-not-appear"), false);
});

// @covers shell-profiles-and-terminal-launch: Launch targets
// @covers shell-profiles-and-terminal-launch: Profile bounds
// @covers shell-profiles-and-terminal-launch: WSL profile constraints
test("validation rejects malformed WSL targets, unsupported startup modes, review-required profiles, duplicates, and collection limits", () => {
  const service = new ShellProfileDiscoveryService(fixtureHost({ platform: "linux", executables: [] }).host);
  const invalidWsl = service.validate(profile({
    target: { kind: "wsl", distribution: "-exec", shellPath: "relative/custom-shell" },
    startupMode: "login",
    requiresReview: true,
  }));
  assert.deepEqual(new Set(invalidWsl.issues.map((entry) => entry.code)), new Set([
    "invalid-distribution",
    "invalid-wsl-shell",
    "unsupported-startup-mode",
    "unsupported-target",
    "review-required",
  ]));

  const duplicates = service.validateProfiles([
    profile(),
    profile({ name: "development SHELL" }),
  ]);
  assert.equal(duplicates.valid, false);
  assert.equal(duplicates.issues.some((entry) => entry.code === "duplicate-id"), true);
  assert.equal(duplicates.issues.some((entry) => entry.code === "duplicate-name"), true);

  const tooMany = service.validateProfiles(Array.from({ length: 65 }, (_, index) => profile({ id: `p-${index}`, name: `Profile ${index}` })));
  assert.equal(tooMany.issues.some((entry) => entry.code === "profile-limit"), true);
});

test("validation and launch share startup-mode support for PowerShell executables", () => {
  const service = new ShellProfileDiscoveryService(fixtureHost({ platform: "win32", executables: [] }).host);
  const result = service.validate(profile({
    target: { kind: "executable", executable: "C:\\Program Files\\PowerShell\\7\\pwsh.exe" },
    startupMode: "login",
  }));

  assert.equal(result.valid, true);
});

// @covers shell-profiles-and-terminal-launch: Launch targets
test("launch resolution preserves an absolute POSIX executable after revalidating it", async () => {
  const fixture = fixtureHost({ platform: "darwin", executables: [["/bin/rbash", "/bin/bash"]] });
  const service = new ShellProfileDiscoveryService(fixture.host);
  const target = { kind: "executable", executable: "/bin/rbash" };
  for (const startupMode of ["default", "login", "non-login"]) {
    assert.deepEqual(await service.resolveTarget(profile({ target, startupMode })), target);
  }

  await assert.rejects(
    service.resolveTarget(profile({ target: { kind: "executable", executable: "/missing/shell" } })),
    (error) => error instanceof ShellProfileDiscoveryError && error.code === "target-unavailable",
  );

  await assert.rejects(
    service.resolveTarget(profile({ target: { kind: "executable", executable: "/missing/shell" }, environment: { API_TOKEN: "never-log-this" } })),
    (error) => error instanceof ShellProfileDiscoveryError
      && error.code === "invalid-profile"
      && !error.message.includes("never-log-this"),
  );
});

test("hostile discovery inputs are capped and the redacted discovery result stays within its protocol budget", async () => {
  const oversizedEtcShells = "/bin/ignored\n".repeat(6_000);
  let etcProbeCount = 0;
  const posix = new ShellProfileDiscoveryService({
    platform: "linux",
    readEtcShells: () => oversizedEtcShells,
    probeExecutable(candidate) {
      etcProbeCount += 1;
      return candidate.startsWith("/bin/") ? candidate : null;
    },
  });
  const posixResult = await posix.discover();
  assert.equal(etcProbeCount, 3, "oversized /etc/shells input is discarded before line processing");
  assert.equal(posixResult.systemExecutable, "/bin/bash");

  const many = Array.from({ length: 10_000 }, (_, index) => `shell-${index}.exe`);
  const longPrefix = `C:\\${"deep-path\\".repeat(390)}`;
  const windows = new ShellProfileDiscoveryService({
    platform: "win32",
    windowsPowerShellCandidates: many,
    powerShell7Candidates: many,
    commandPromptCandidates: many,
    gitBashCandidates: many,
    listWslDistributions: () => Array.from({ length: 10_000 }, (_, index) => `Distribution ${index}`),
    probeExecutable(candidate) {
      if (candidate === "wsl.exe") return "C:\\Windows\\System32\\wsl.exe";
      return `${longPrefix}${candidate}`;
    },
  });
  const windowsResult = await windows.discover();
  const serializedBytes = new TextEncoder().encode(JSON.stringify(windowsResult)).byteLength;
  assert.equal(windowsResult.discoveredProfiles.length <= 128, true);
  assert.equal(serializedBytes <= 24 * 1024, true);
  assert.equal(windowsResult.systemProfile.id, "system", "System default is retained when discovery is truncated");
  assert.equal(windowsResult.discoveredProfiles.every((entry) => entry.name.length <= 128), true);
});

test("host call deadlines abort and bound hanging discovery adapters", async (t) => {
  // The deadline runs on the test's clock. A host call's deadline is armed
  // before the adapter is called, so each call is where time is moved on.
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const signals = [];
  const callWaiters = new Set();
  const hang = (signal) => {
    signals.push(signal);
    for (const waiter of [...callWaiters]) {
      if (signals.length < waiter.count) continue;
      callWaiters.delete(waiter);
      waiter.resolve();
    }
    return new Promise(() => {});
  };
  /** Settles once `count` host calls have been made. */
  const called = (count) => signals.length >= count
    ? Promise.resolve()
    : new Promise((resolve) => callWaiters.add({ count, resolve }));
  const service = new ShellProfileDiscoveryService({
    platform: "darwin",
    accountShell: "/bin/hanging",
    readEtcShells: hang,
    probeExecutable: (_candidate, signal) => hang(signal),
  }, { hostCallTimeoutMs: 10 });

  const discovered = service.discover();
  for (let count = 1; count <= 5; count += 1) {
    await called(count);
    const signal = signals[count - 1];
    if (signal.aborted) continue;
    t.mock.timers.tick(9);
    assert.equal(signal.aborted, false, `host call ${count} was abandoned before its deadline`);
    t.mock.timers.tick(1);
    assert.equal(signal.aborted, true, `host call ${count} outlived its deadline`);
  }
  const result = await discovered;
  assert.equal(result.systemProfile.availability.available, false);
  assert.equal(signals.length, 5);
  assert.equal(signals.every((signal) => signal.aborted), true);
});

test("a service account's refusing shell is never the system shell", async () => {
  const fixture = fixtureHost({
    platform: "linux",
    accountShell: "/usr/sbin/nologin",
    environmentShell: "/usr/sbin/nologin",
    etcShells: "/bin/false\n/bin/bash\n",
    executables: [["/usr/sbin/nologin", "/usr/sbin/nologin"], ["/bin/false", "/bin/false"], ["/bin/bash", "/bin/bash"], ["/bin/sh", "/bin/sh"]],
  });
  const result = await new ShellProfileDiscoveryService(fixture.host).discover();

  assert.equal(result.systemExecutable, "/bin/bash");
  assert.equal(fixture.probes.includes("/usr/sbin/nologin"), false);
  assert.equal(fixture.probes.includes("/bin/false"), false);
});
