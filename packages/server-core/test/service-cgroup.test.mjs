import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  CORE_CPU_WEIGHT,
  WORKLOAD_CPU_WEIGHT,
  SESSION_WRAPPER_SCRIPT,
  detectServiceCgroup,
  effectiveMemoryMax,
  holderPlacement,
  joinWorkloadGroup,
  memoryProtectionGranted,
  nodeServiceCgroupFs,
  ownOomScore,
  parseSessionsMemoryHigh,
  placeHolder,
  prepareServiceCgroups,
  reportShellAsForeground,
  resetOomScore,
  resetOwnOomScore,
  sessionPlacement,
} from "../dist/serviceCgroup/index.js";
import { isHolderSessionId } from "../dist/sessionHolder/paths.js";

const GiB = 1024 ** 3;
const SERVICE = "/system.slice/terminay-server.service";
const PID = 4321;

/**
 * A cgroup2 tree and /proc in a temporary directory, behaving like cgroupfs
 * where the code depends on it: a new group gets its control files and is
 * offered the controllers its parent enabled; `+controller` writes add to
 * `cgroup.subtree_control` and fail for one not offered; writing a PID to a
 * `cgroup.procs` moves it there.
 */
function fakeHost(t, { own = `${SERVICE}/server`, memTotalKb = 24 * 1024 * 1024, score = "0" } = {}) {
  const base = mkdtempSync(join(tmpdir(), "terminay-cgroup-"));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const mount = join(base, "cgroup");
  const proc = join(base, "proc");
  mkdirSync(mount, { recursive: true });
  mkdirSync(join(proc, "self"), { recursive: true });
  writeFileSync(join(mount, "cgroup.controllers"), "cpu io memory pids\n");
  writeFileSync(join(mount, "cgroup.subtree_control"), "cpu io memory pids\n");
  writeFileSync(join(proc, "self/cgroup"), `0::${own}\n`);
  writeFileSync(join(proc, "self/oom_score_adj"), `${score}\n`);
  writeFileSync(join(proc, "meminfo"), `MemTotal:       ${memTotalKb} kB\nMemFree: 1 kB\n`);
  const groups = new Set();
  const controlFiles = (dir, files = {}) => {
    groups.add(dir);
    const parentControl = join(dirname(dir), "cgroup.subtree_control");
    const defaults = {
      "cgroup.procs": "",
      "cgroup.subtree_control": "",
      "cgroup.events": "populated 0\nfrozen 0\n",
      "cgroup.controllers": existsSync(parentControl) ? readFileSync(parentControl, "utf8") : "",
      "memory.max": "max\n",
      "memory.low": "0\n",
      "memory.min": "0\n",
    };
    for (const [name, value] of Object.entries({ ...defaults, ...files })) writeFileSync(join(dir, name), value);
  };
  const group = (path, files = {}) => {
    const dir = join(mount, path);
    mkdirSync(dir, { recursive: true });
    controlFiles(dir, files);
    return dir;
  };
  const sh = join(base, "sh");
  writeFileSync(sh, "#!/bin/sh\n");
  chmodSync(sh, 0o755);
  const shell = join(base, "bash it's");
  writeFileSync(shell, "#!/bin/sh\n");
  chmodSync(shell, 0o755);
  const writes = [];
  const fs = {
    ...nodeServiceCgroupFs,
    readFile(path) {
      // Live, as in cgroupfs: what the parent enables now.
      const parentControl = join(dirname(dirname(path)), "cgroup.subtree_control");
      if (path.endsWith("/cgroup.controllers") && groups.has(dirname(path)) && existsSync(parentControl))
        return readFileSync(parentControl, "utf8");
      // Populated while it has a process, unless a test says otherwise.
      if (path.endsWith("/cgroup.events") && readFileSync(join(dirname(path), "cgroup.procs"), "utf8").trim() !== "")
        return "populated 1\nfrozen 0\n";
      return nodeServiceCgroupFs.readFile(path);
    },
    writeFile(path, data) {
      writes.push([path.startsWith(mount) ? path.slice(mount.length) : path.slice(base.length), data]);
      if (fs.failOn?.(path, data)) {
        const error = new Error(`EACCES: permission denied, open '${path}'`);
        error.code = "EACCES";
        throw error;
      }
      if (path.endsWith("/cgroup.subtree_control")) {
        // No internal processes: a group with its own process hands nothing on.
        if (readFileSync(join(dirname(path), "cgroup.procs"), "utf8").trim() !== "" && data.startsWith("+")) {
          const error = new Error("EBUSY: resource busy");
          error.code = "EBUSY";
          throw error;
        }
        const offered = fs.readFile(join(dirname(path), "cgroup.controllers")).split(/\s+/);
        const current = new Set(readFileSync(path, "utf8").split(/\s+/).filter(Boolean));
        for (const word of data.split(/\s+/).filter(Boolean)) {
          if (!offered.includes(word.slice(1))) {
            const error = new Error("EINVAL: invalid argument");
            error.code = "EINVAL";
            throw error;
          }
          current.add(word.slice(1));
        }
        nodeServiceCgroupFs.writeFile(path, [...current].join(" "));
        return;
      }
      if (path.endsWith("/cgroup.procs") && groups.has(dirname(path))) {
        for (const other of groups) {
          const file = join(other, "cgroup.procs");
          if (!existsSync(file)) continue;
          const left = readFileSync(file, "utf8").split("\n").filter((line) => line && line !== String(data));
          writeFileSync(file, left.map((line) => `${line}\n`).join(""));
        }
        writeFileSync(path, `${readFileSync(path, "utf8")}${data}\n`);
        return;
      }
      nodeServiceCgroupFs.writeFile(path, data);
    },
    mkdir(path) {
      const existed = existsSync(path);
      nodeServiceCgroupFs.mkdir(path);
      if (!existed) controlFiles(path);
    },
    rmdir(path) {
      groups.delete(path);
      rmSync(path, { recursive: true });
    },
  };
  return { base, mount, proc, group, writes, fs, shell, host: { platform: "linux", mount, proc, sh, pid: PID, fs } };
}

/** The service group with the server in it, as systemd 254+ starts it. */
function delegated(t, options = {}, rootFiles = {}) {
  const fake = fakeHost(t, options);
  fake.group(SERVICE, { "cgroup.controllers": "cpu io memory pids\n", ...rootFiles });
  fake.group(`${SERVICE}/server`, { "cgroup.procs": `${PID}\n` });
  return fake;
}

const read = (fake, path) => readFileSync(join(fake.mount, path), "utf8").trim();

// @covers server-resource-isolation: Without a delegated control group the server runs unchanged
test("detection: active only for a delegated server leaf on Linux with cgroup v2 and a shell", (t) => {
  const ok = delegated(t);
  assert.deepEqual(detectServiceCgroup(ok.host), {
    active: true,
    root: join(ok.mount, SERVICE),
    self: join(ok.mount, `${SERVICE}/server`),
  });

  assert.equal(detectServiceCgroup({ ...ok.host, platform: "darwin" }).reason, "not Linux");

  const noV2 = fakeHost(t);
  rmSync(join(noV2.mount, "cgroup.controllers"));
  assert.match(detectServiceCgroup(noV2.host).reason, /cgroup v2 is not mounted/);

  // systemd before 254 ignores DelegateSubgroup=: the server is in the service group itself.
  const oldSystemd = fakeHost(t, { own: SERVICE });
  oldSystemd.group(SERVICE);
  assert.match(detectServiceCgroup(oldSystemd.host).reason, /not a delegated server subgroup/);

  // A container's root group.
  const container = fakeHost(t, { own: "/" });
  assert.equal(detectServiceCgroup(container.host).active, false);

  // A group named server that is not delegated.
  const notDelegated = delegated(t);
  const root = join(notDelegated.mount, SERVICE);
  notDelegated.fs.writable = (path) => !path.startsWith(`${root}/cgroup.`);
  assert.match(detectServiceCgroup(notDelegated.host).reason, /is not delegated/);

  const noShell = delegated(t);
  assert.match(detectServiceCgroup({ ...noShell.host, sh: join(noShell.base, "missing") }).reason, /is missing/);
});

// @covers server-resource-isolation: The workload throttle is configurable
test("memory.high: default 80%, percentages, sizes, max, and invalid values", () => {
  assert.equal(parseSessionsMemoryHigh(undefined, 10 * GiB), 8 * GiB);
  assert.equal(parseSessionsMemoryHigh("", 10 * GiB), 8 * GiB);
  assert.equal(parseSessionsMemoryHigh("50%", 10 * GiB), 5 * GiB);
  assert.equal(parseSessionsMemoryHigh("100%", 12345), 12345);
  assert.equal(parseSessionsMemoryHigh("0.5%", 1000), 5);
  assert.equal(parseSessionsMemoryHigh("8G", 1), 8 * GiB);
  assert.equal(parseSessionsMemoryHigh("512m", 1), 512 * 1024 ** 2);
  assert.equal(parseSessionsMemoryHigh("2t", 1), 2 * 1024 ** 4);
  assert.equal(parseSessionsMemoryHigh("10000", 1), 10000, "the kernel rounds to a page, not the server");
  assert.equal(parseSessionsMemoryHigh(" max ", 1), "max");
  for (const bad of ["lots", "0%", "101%", "-1G", "8GB", "0", "1.5G", "%", "MAX", "99999999999T"])
    assert.throws(() => parseSessionsMemoryHigh(bad, GiB), /TERMINAY_SESSIONS_MEMORY_HIGH=.*percentage.*8G.*max/, bad);
});

test("effective memory.max is the tightest limit from the group up", (t) => {
  const { group, host, mount } = fakeHost(t);
  group("/system.slice", { "memory.max": "max\n" });
  group(SERVICE, { "memory.max": String(6 * GiB) });
  group(`${SERVICE}/server`, { "memory.max": String(9 * GiB) });
  assert.equal(effectiveMemoryMax(host, join(mount, `${SERVICE}/server`)), 6 * GiB);
  assert.equal(effectiveMemoryMax(host, join(mount, "/system.slice")), undefined);
});

// @covers server-resource-isolation: The server and holders get CPU ahead of the workload
// @covers server-resource-isolation: The server keeps its work in its own control groups
// @covers server-resource-isolation: The server writes only inside its own subtree
test("prepare adopts strays, enables each controller, and builds the layout", (t) => {
  const fake = delegated(t, { memTotalKb: 10 * 1024 * 1024 }, { "cgroup.procs": "4242\n4343\n", "memory.max": String(5 * GiB) });
  const detection = detectServiceCgroup(fake.host);
  const first = prepareServiceCgroups(detection, { memoryHighValue: undefined, host: fake.host });
  assert.deepEqual(first.failures, []);
  assert.deepEqual(first.adopted, [4242, 4343]);
  assert.deepEqual(first.unmovable, []);
  assert.deepEqual(first.controllers, ["cpu", "memory", "pids"]);
  // 80% of the service's own 5 GiB limit, not the host's 10 GiB.
  assert.equal(first.sessionsMemoryHigh, 4 * GiB);
  assert.deepEqual(fake.writes, [
    [`${SERVICE}/adopted/cgroup.procs`, "4242"],
    [`${SERVICE}/adopted/cgroup.procs`, "4343"],
    [`${SERVICE}/cgroup.subtree_control`, "+cpu"],
    [`${SERVICE}/cgroup.subtree_control`, "+memory"],
    [`${SERVICE}/cgroup.subtree_control`, "+pids"],
    [`${SERVICE}/cgroup.subtree_control`, "+io"],
    [`${SERVICE}/workload/cgroup.subtree_control`, "+cpu"],
    [`${SERVICE}/workload/cgroup.subtree_control`, "+memory"],
    [`${SERVICE}/workload/cgroup.subtree_control`, "+pids"],
    [`${SERVICE}/workload/sessions/cgroup.subtree_control`, "+cpu"],
    [`${SERVICE}/workload/sessions/cgroup.subtree_control`, "+memory"],
    [`${SERVICE}/workload/sessions/cgroup.subtree_control`, "+pids"],
    [`${SERVICE}/server/cpu.weight`, String(CORE_CPU_WEIGHT)],
    [`${SERVICE}/holders/cpu.weight`, String(CORE_CPU_WEIGHT)],
    [`${SERVICE}/workload/cpu.weight`, String(WORKLOAD_CPU_WEIGHT)],
    [`${SERVICE}/workload/memory.high`, String(4 * GiB)],
    // 10% and 5% of the same 5 GiB.
    [`${SERVICE}/server/memory.min`, String(GiB / 2)],
    [`${SERVICE}/holders/memory.min`, String(GiB / 4)],
  ]);
  // In the service group itself, only membership and subtree control.
  for (const [path] of fake.writes) {
    const inService = path.slice(SERVICE.length + 1);
    if (!inService.includes("/")) assert.equal(inService, "cgroup.subtree_control", path);
  }
  for (const name of ["holders", "workload/sessions", "workload/extensions", "workload/desktop"])
    assert.ok(existsSync(join(fake.mount, SERVICE, name, "cgroup.procs")), name);
  // The strays are still running, so adopted/ stays.
  assert.equal(read(fake, `${SERVICE}/adopted/cgroup.procs`), "4242\n4343");

  // A restart once they have gone: adopted/ is removed, values re-applied.
  writeFileSync(join(fake.mount, SERVICE, "adopted/cgroup.procs"), "");
  fake.writes.length = 0;
  const second = prepareServiceCgroups(detection, { memoryHighValue: "max", host: fake.host });
  assert.deepEqual(second.adopted, []);
  assert.deepEqual(second.failures, []);
  assert.ok(!existsSync(join(fake.mount, SERVICE, "adopted")));
  assert.equal(read(fake, `${SERVICE}/workload/memory.high`), "max");
});

// @covers server-resource-isolation: The server and holders get CPU ahead of the workload
test("prepare enables only offered controllers and carries on past what it cannot do", (t) => {
  const fake = delegated(t, {}, { "cgroup.procs": "999\n" });
  writeFileSync(join(fake.mount, SERVICE, "cgroup.controllers"), "memory pids\n");
  // A root process started in a terminal cannot be moved.
  fake.fs.failOn = (path, data) => path.endsWith("/adopted/cgroup.procs") && data === "999";
  const detection = detectServiceCgroup(fake.host);
  const blocked = prepareServiceCgroups(detection, { memoryHighValue: "50%", host: fake.host });
  assert.deepEqual(blocked.unmovable, [999]);
  // It keeps the service group populated, so no controller can be enabled.
  assert.deepEqual(blocked.controllers, []);
  assert.ok(blocked.failures.some((failure) => failure.code === "EBUSY"));
  assert.ok(!fake.writes.some(([path]) => path.endsWith("cpu.weight") || path.endsWith("memory.high")));
  assert.ok(blocked.failures.some((failure) => failure.path.endsWith("/adopted/cgroup.procs")));
  assert.ok(blocked.failures.some((failure) => failure.message === "the cpu controller is not delegated"));
  assert.equal(fake.writes.filter(([path]) => path.endsWith("/adopted/cgroup.procs")).length, 5, "five passes");
  // The groups still exist, so terminals are still placed.
  assert.ok(existsSync(join(fake.mount, SERVICE, "workload/sessions")));

  // Once it has gone: memory and pids, never cpu.
  fake.fs.failOn = undefined;
  writeFileSync(join(fake.mount, SERVICE, "cgroup.procs"), "");
  writeFileSync(join(fake.mount, SERVICE, "cgroup.subtree_control"), "");
  fake.writes.length = 0;
  const prepared = prepareServiceCgroups(detection, { memoryHighValue: "50%", host: fake.host });
  assert.deepEqual(prepared.controllers, ["memory", "pids"]);
  assert.ok(!fake.writes.some(([path, data]) => data === "+cpu" || path.endsWith("cpu.weight")));
  assert.ok(fake.writes.some(([path]) => path.endsWith("workload/memory.high")));
});

// @covers server-resource-isolation: The workload throttle is configurable
// @covers server-resource-isolation: Without a delegated control group the server runs unchanged
test("prepare keeps going past a failed write and rejects an invalid throttle before writing", (t) => {
  const fake = delegated(t);
  const detection = detectServiceCgroup(fake.host);
  fake.fs.failOn = (path) => path.endsWith("workload/memory.high");
  const prepared = prepareServiceCgroups(detection, { memoryHighValue: "50%", host: fake.host });
  assert.equal(prepared.failures.length, 1);
  assert.equal(prepared.failures[0].code, "EACCES");
  assert.equal(read(fake, `${SERVICE}/workload/cpu.weight`), "100");

  fake.writes.length = 0;
  assert.throws(() => prepareServiceCgroups(detection, { memoryHighValue: "lots", host: fake.host }), /TERMINAY_SESSIONS_MEMORY_HIGH/);
  assert.deepEqual(fake.writes, []);
});

// @covers server-resource-isolation: Session groups are removed once empty
test("prepare sweeps session groups left from before, but not new ones", (t) => {
  const fake = delegated(t);
  const detection = detectServiceCgroup(fake.host);
  prepareServiceCgroups(detection, { memoryHighValue: undefined, host: fake.host });
  const sessions = join(fake.mount, SERVICE, "workload/sessions");
  fake.fs.mkdir(join(sessions, "old"));
  fake.fs.mkdir(join(sessions, "new"));
  const now = Date.now() + 61_000;
  fake.fs.changedAt = (path) => (path.endsWith("/new") ? now : statSync(path).mtimeMs);
  prepareServiceCgroups(detection, { memoryHighValue: undefined, host: fake.host, now });
  assert.ok(!existsSync(join(sessions, "old")));
  assert.ok(existsSync(join(sessions, "new")));
});

// @covers server-resource-isolation: A terminal's process tree is born in its own group
// @covers server-resource-isolation: Session groups are removed once empty
test("session placement: wrapper argv, pass-through cases, release only when empty, sweep", (t) => {
  const fake = fakeHost(t);
  const sessions = fake.group("/svc/sessions");
  const placement = sessionPlacement({ sessionsGroup: sessions, resetScore: false }, fake.host);

  const spawned = placement.spawnCommand("s-1", fake.shell, ["-l", "a b", '"q"']);
  assert.deepEqual(spawned, {
    file: fake.host.sh,
    args: ["-c", SESSION_WRAPPER_SCRIPT, "terminay-session", join(sessions, "s-1"), fake.shell, "-l", "a b", '"q"'],
  });
  assert.ok(existsSync(join(sessions, "s-1")));

  // Unsafe ids get no group, and with no score to reset, no wrapper.
  for (const unsafe of ["../x", "a/b", "", ".hidden", ".."])
    assert.deepEqual(placement.spawnCommand(unsafe, fake.shell, []), { file: fake.shell, args: [] }, unsafe);
  // A shell that is not there, or not absolute, fails as it always has.
  assert.deepEqual(placement.spawnCommand("s-2", "/no/such/shell", ["-l"]), { file: "/no/such/shell", args: ["-l"] });
  assert.deepEqual(placement.spawnCommand("s-2", "bash", [], "/nowhere"), { file: "bash", args: [] });
  assert.deepEqual(placement.spawnCommand("s-2", "./bash", [], fake.base), { file: "./bash", args: [] });
  assert.deepEqual(placement.spawnCommand("s-2", fake.base, []), { file: fake.base, args: [] }, "a directory is no shell");
  assert.ok(!existsSync(join(sessions, "s-2")));
  // A bare name found on the shell's PATH is wrapped as it is: exec finds it.
  assert.deepEqual(placement.spawnCommand("s-4", "bash it's", ["-l"], `/nowhere:${fake.base}`).args.slice(3), [join(sessions, "s-4"), "bash it's", "-l"]);
  // Names the kernel uses for control files never become a group.
  for (const reserved of ["cgroup.procs", "memory.high", "cpu.weight"])
    assert.deepEqual(placement.spawnCommand(reserved, fake.shell, []), { file: fake.shell, args: [] }, reserved);
  // Without the wrapper's shell, spawn directly.
  const noSh = sessionPlacement({ sessionsGroup: sessions, resetScore: true }, { ...fake.host, sh: join(fake.base, "missing") });
  assert.deepEqual(noSh.spawnCommand("s-5", fake.shell, []), { file: fake.shell, args: [] });
  // Elsewhere, nothing.
  const mac = sessionPlacement({ sessionsGroup: sessions, resetScore: true }, { ...fake.host, platform: "darwin" });
  assert.deepEqual(mac.spawnCommand("s-3", fake.shell, []), { file: fake.shell, args: [] });

  writeFileSync(join(sessions, "s-1", "cgroup.events"), "populated 1\n");
  placement.release("s-1");
  assert.ok(existsSync(join(sessions, "s-1")), "a populated group stays");
  writeFileSync(join(sessions, "s-1", "cgroup.events"), "populated 0\n");
  placement.release("s-1");
  assert.ok(!existsSync(join(sessions, "s-1")));

  for (const id of ["live", "gone", "busy"]) placement.spawnCommand(id, fake.shell, []);
  writeFileSync(join(sessions, "busy", "cgroup.events"), "populated 1\n");
  placement.sweep(new Set(["live"]));
  assert.ok(existsSync(join(sessions, "gone")), "a group made in the last minute is left alone");
  placement.sweep(new Set(["live"]), Date.now() + 61_000);
  assert.ok(existsSync(join(sessions, "live")));
  assert.ok(!existsSync(join(sessions, "gone")));
  assert.ok(existsSync(join(sessions, "busy")));
  assert.ok(existsSync(join(sessions, "cgroup.procs")), "control files are never touched");
});

test("session placement without a group still drops the protection", (t) => {
  const fake = fakeHost(t);
  const placement = sessionPlacement({ resetScore: true }, fake.host);
  assert.deepEqual(placement.spawnCommand("s-1", fake.shell, ["-l"]), {
    file: fake.host.sh,
    args: ["-c", SESSION_WRAPPER_SCRIPT, "terminay-session", "", fake.shell, "-l"],
  });
  placement.release("s-1");
  placement.sweep(new Set());
});

// @covers server-resource-isolation: A terminal's process tree is born in its own group
test("every session id the server issues gets its own group", (t) => {
  const fake = fakeHost(t);
  const sessions = fake.group("/svc/sessions");
  const placement = sessionPlacement({ sessionsGroup: sessions, resetScore: true }, fake.host);
  // The terminal service names sessions `<server id>:session:<n>` (#1225).
  for (const id of ["fierce-maple:session:12", "srv_1.a:session:1", "a:b"]) {
    assert.ok(isHolderSessionId(id), id);
    assert.equal(placement.spawnCommand(id, fake.shell, []).args[3], join(sessions, id), id);
    assert.ok(existsSync(join(sessions, id)), id);
  }
  placement.release("fierce-maple:session:12");
  assert.ok(!existsSync(join(sessions, "fierce-maple:session:12")));
  placement.sweep(new Set(), Date.now() + 61_000);
  assert.deepEqual(readdirSync(sessions).filter((name) => name.includes(":")), []);
});

// @covers server-resource-isolation: Only the server and session holders are protected from the out-of-memory killer
test("the wrapper joins the group, resets its score, and becomes the program with its arguments intact", (t) => {
  if (process.platform !== "linux") return t.skip("Linux only");
  const dir = mkdtempSync(join(tmpdir(), "terminay-wrapper-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "cgroup.procs"), "");
  const program = ["/bin/sh", "-c", 'echo "pid=$$ arg=$1"; cat /proc/self/oom_score_adj', "x", "a b'c"];
  const result = spawnSync("/bin/sh", ["-c", SESSION_WRAPPER_SCRIPT, "terminay-session", dir, ...program], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  const [line, score] = result.stdout.trim().split("\n");
  const joined = readFileSync(join(dir, "cgroup.procs"), "utf8").trim();
  // exec kept the PID: the program's $$ is the PID the wrapper wrote.
  assert.equal(line, `pid=${joined} arg=a b'c`);
  assert.equal(score, "0");

  // No group: nothing is joined, the score is still reset.
  const ungrouped = spawnSync("/bin/sh", ["-c", SESSION_WRAPPER_SCRIPT, "terminay-session", "", ...program], { encoding: "utf8" });
  assert.equal(ungrouped.status, 0, ungrouped.stderr);
  assert.match(ungrouped.stdout, /^pid=\d+ arg=a b'c\n0\n$/);
  assert.deepEqual(readdirSync(dir), ["cgroup.procs"]);

  // A group it cannot join still starts the program.
  const unjoinable = spawnSync("/bin/sh", ["-c", SESSION_WRAPPER_SCRIPT, "terminay-session", join(dir, "missing"), "/bin/echo", "started"], { encoding: "utf8" });
  assert.equal(unjoinable.stdout.trim(), "started");
  assert.equal(unjoinable.stderr, "", "nothing reaches the terminal");

  // An inherited errexit (bash reads SHELLOPTS) does not stop the program.
  const strict = spawnSync("/bin/sh", ["-e", "-c", SESSION_WRAPPER_SCRIPT, "terminay-session", join(dir, "missing"), "/bin/echo", "started"], { encoding: "utf8" });
  assert.equal(strict.stdout.trim(), "started");
  assert.equal(strict.stderr, "");
});

test("a holder moves itself into holders/ once the server has prepared the layout", (t) => {
  const fake = delegated(t);
  assert.equal(placeHolder(fake.host), undefined, "nothing to do before the layout, at an ordinary score");
  prepareServiceCgroups(detectServiceCgroup(fake.host), { memoryHighValue: undefined, host: fake.host });
  fake.writes.length = 0;
  const placement = placeHolder(fake.host);
  assert.ok(placement);
  assert.deepEqual(fake.writes, [[`${SERVICE}/holders/cgroup.procs`, String(PID)]]);
  placement.spawnCommand("s-1", fake.shell, []);
  assert.ok(existsSync(join(fake.mount, SERVICE, "workload/sessions/s-1")));

  // Already there: no move.
  writeFileSync(join(fake.proc, "self/cgroup"), `0::${SERVICE}/holders\n`);
  fake.writes.length = 0;
  assert.ok(placeHolder(fake.host));
  assert.deepEqual(fake.writes.filter(([path]) => path.endsWith("cgroup.procs")), []);
  assert.equal(placeHolder({ ...fake.host, platform: "win32" }), undefined);
});

test("a protected holder without a layout still starts shells unprotected", (t) => {
  const fake = fakeHost(t, { own: SERVICE, score: "-500" });
  fake.group(SERVICE);
  assert.equal(ownOomScore(fake.host), -500);
  const placement = placeHolder(fake.host);
  assert.ok(placement);
  assert.deepEqual(placement.spawnCommand("s-1", fake.shell, []).args.slice(3, 5), ["", fake.shell]);
});

// @covers server-resource-isolation: The server keeps its work in its own control groups
test("extension hosts and the desktop join their workload group", (t) => {
  const fake = delegated(t);
  assert.equal(joinWorkloadGroup("extensions", fake.host), false, "nothing before the layout");
  prepareServiceCgroups(detectServiceCgroup(fake.host), { memoryHighValue: undefined, host: fake.host });
  fake.writes.length = 0;
  assert.equal(joinWorkloadGroup("extensions", fake.host), true);
  assert.equal(joinWorkloadGroup("desktop", fake.host), true);
  assert.deepEqual(fake.writes, [
    [`${SERVICE}/workload/extensions/cgroup.procs`, String(PID)],
    [`${SERVICE}/workload/desktop/cgroup.procs`, String(PID)],
  ]);
  assert.equal(joinWorkloadGroup("desktop", { ...fake.host, platform: "darwin" }), false);
});

// @covers server-resource-isolation: Only holders in place take new terminals
test("holder placement: only a holder in holders/ is in place under a delegated server", (t) => {
  const fake = delegated(t);
  const at = (pid, path) => {
    mkdirSync(join(fake.proc, String(pid)), { recursive: true });
    writeFileSync(join(fake.proc, String(pid), "cgroup"), `0::${path}\n`);
  };
  at(10, `${SERVICE}/holders`);
  at(11, `${SERVICE}/adopted`);
  at(12, SERVICE);
  assert.equal(holderPlacement(10, fake.host), "ok");
  assert.equal(holderPlacement(11, fake.host), "outside");
  assert.equal(holderPlacement(12, fake.host), "outside");
  assert.equal(holderPlacement(13, fake.host), "unknown");
  // Not delegated: every holder is where it should be.
  const plain = fakeHost(t, { own: SERVICE });
  plain.group(SERVICE);
  assert.equal(holderPlacement(11, plain.host), "ok");
});

test("a throttle of a share of unknown memory is no throttle, and says so", (t) => {
  const fake = delegated(t);
  rmSync(join(fake.proc, "meminfo"));
  const detection = detectServiceCgroup(fake.host);
  const unknown = prepareServiceCgroups(detection, { memoryHighValue: undefined, host: fake.host });
  assert.equal(unknown.sessionsMemoryHigh, "max");
  assert.ok(unknown.failures.some((failure) => failure.code === "UNKNOWN"));
  const sized = prepareServiceCgroups(detection, { memoryHighValue: "4G", host: fake.host });
  assert.equal(sized.sessionsMemoryHigh, 4 * GiB);
  assert.deepEqual(sized.failures, []);
});

test("a controller the service group lacks is reported once, not for every group", (t) => {
  const fake = delegated(t);
  writeFileSync(join(fake.mount, SERVICE, "cgroup.controllers"), "memory pids\n");
  const prepared = prepareServiceCgroups(detectServiceCgroup(fake.host), { memoryHighValue: undefined, host: fake.host });
  assert.deepEqual(prepared.failures.map((failure) => failure.message), ["the cpu controller is not delegated"]);
});

test("the configured shell is reported as foreground, not the wrapper", () => {
  const listeners = [];
  const child = {
    process: "/bin/sh",
    pid: 7,
    onExit(listener) {
      listeners.push(listener);
      return this;
    },
  };
  // /proc/7/stat: the TTY's foreground process group (tpgid) is the shell's.
  const proc = mkdtempSync(join(tmpdir(), "terminay-fg-"));
  mkdirSync(join(proc, "7"));
  const stat = (tpgid) => writeFileSync(join(proc, "7", "stat"), `7 (sh) S 1 7 7 34816 ${tpgid} 4194560 0 0`);
  stat(7);
  const host = { platform: "linux", proc, mount: "/sys/fs/cgroup", sh: "/bin/sh", pid: 1, fs: nodeServiceCgroupFs };
  const reported = reportShellAsForeground(child, "/bin/sh", "/usr/bin/zsh", host);
  assert.equal(reported.process, "/usr/bin/zsh");
  assert.equal(reported.pid, 7);
  reported.onExit(() => undefined);
  assert.equal(listeners.length, 1, "methods run against the real child");
  child.process = "vim";
  assert.equal(reported.process, "vim", "a real foreground program is unchanged");
  // A #!/bin/sh script in the foreground has its own process group.
  child.process = "/bin/sh";
  stat(812);
  assert.equal(reported.process, "/bin/sh");
  rmSync(proc, { recursive: true, force: true });
  assert.equal(reportShellAsForeground(child, "/usr/bin/zsh", "/usr/bin/zsh"), child);
});

test("resetOomScore writes 0 for a real child and never throws", (t) => {
  const fake = fakeHost(t);
  mkdirSync(join(fake.proc, "77"));
  assert.equal(resetOomScore(77, fake.host), true);
  assert.equal(readFileSync(join(fake.proc, "77/oom_score_adj"), "utf8"), "0");
  assert.equal(resetOomScore(78, fake.host), false, "no such process");
  assert.equal(resetOomScore(undefined, fake.host), false);
  assert.equal(resetOomScore(-1, fake.host), false);
  assert.equal(resetOomScore(77, { ...fake.host, platform: "darwin" }), false);
  assert.equal(resetOwnOomScore(fake.host), false, "already 0");
  writeFileSync(join(fake.proc, "self/oom_score_adj"), "-500\n");
  assert.equal(resetOwnOomScore(fake.host), true);
  assert.equal(readFileSync(join(fake.proc, "self/oom_score_adj"), "utf8"), "0");

});

test("resetOomScore takes on a real child process", async (t) => {
  if (process.platform !== "linux") return t.skip("Linux only");
  const { spawn } = await import("node:child_process");
  const child = spawn("sleep", ["30"], { stdio: "ignore" });
  t.after(() => child.kill("SIGKILL"));
  await new Promise((resolve) => child.once("spawn", resolve));
  // Raising a same-user process's score needs no privilege; 0 is at or above
  // whatever this test runner inherited.
  assert.equal(resetOomScore(child.pid), true);
  assert.equal(readFileSync(`/proc/${child.pid}/oom_score_adj`, "utf8").trim(), "0");
});

/** Run `entry` under a raised score, as a protected server would, and read the child's score once it has started. */
/** A runner started above 0 by its supervisor (a container's --oom-score-adj) cannot go back to 0. */
const raisedFloor = () => process.platform === "linux" && Number(readFileSync("/proc/self/oom_score_adj", "utf8")) > 0;

async function scoreOfStartedChild(t, entry) {
  const { fork } = await import("node:child_process");
  const { setTimeout: delay } = await import("node:timers/promises");
  const before = readFileSync("/proc/self/oom_score_adj", "utf8").trim();
  writeFileSync("/proc/self/oom_score_adj", "100");
  t.after(() => writeFileSync("/proc/self/oom_score_adj", before));
  const child = fork(entry, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
  t.after(() => child.kill("SIGKILL"));
  await new Promise((resolve) => child.once("spawn", resolve));
  let score = "100";
  for (let attempt = 0; attempt < 100 && score !== "0"; attempt += 1) {
    await delay(20);
    score = readFileSync(`/proc/${child.pid}/oom_score_adj`, "utf8").trim();
  }
  return score;
}

// @covers server-resource-isolation: Only the server and session holders are protected from the out-of-memory killer
test("the extension child gives up the server's protection before loading anything", async (t) => {
  if (process.platform !== "linux") return t.skip("Linux only");
  if (raisedFloor()) return t.skip("this runner's score cannot be lowered to 0");
  assert.equal(await scoreOfStartedChild(t, new URL("../dist/extensions/child.js", import.meta.url)), "0");
});

// @covers server-resource-isolation: Only the server and session holders are protected from the out-of-memory killer
test("the server-desktop holder gives up the server's protection before starting a desktop", async (t) => {
  if (process.platform !== "linux") return t.skip("Linux only");
  if (raisedFloor()) return t.skip("this runner's score cannot be lowered to 0");
  // It exits at once without a desktop to hold, so its score is read as it exits.
  const before = readFileSync("/proc/self/oom_score_adj", "utf8").trim();
  writeFileSync("/proc/self/oom_score_adj", "100");
  t.after(() => writeFileSync("/proc/self/oom_score_adj", before));
  const hook = 'import { readFileSync } from "node:fs"; process.on("exit", () => process.stdout.write("score " + readFileSync("/proc/self/oom_score_adj", "utf8").trim()));';
  const result = spawnSync(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(hook)}`, new URL("../dist/serverDesktop/holderEntry.js", import.meta.url).pathname], { encoding: "utf8", timeout: 30_000, stdio: ["ignore", "pipe", "pipe"] });
  assert.match(result.stdout, /score 0$/);
});

/** A process as `/proc/<pid>` shows it, with an out-of-memory score. */
function runs(fake, pid, argv, score = -500) {
  mkdirSync(join(fake.proc, String(pid)), { recursive: true });
  writeFileSync(join(fake.proc, String(pid), "cmdline"), argv.map((arg) => `${arg}\0`).join(""));
  writeFileSync(join(fake.proc, String(pid), "oom_score_adj"), `${score}\n`);
}
const HOLDER = ["/opt/terminay/versions/stable-1/bin/node", "/opt/terminay/versions/stable-1/server/dist/sessionHolderEntry.js"];
const score = (fake, pid) => Number(readFileSync(join(fake.proc, String(pid), "oom_score_adj"), "utf8"));
const prepare = (fake, memoryHighValue) => prepareServiceCgroups(detectServiceCgroup(fake.host), { memoryHighValue, host: fake.host });

// @covers server-resource-isolation: Only session holders stay in the holders group
test("prepare moves strays out of holders/ and leaves the session holders (#1224)", (t) => {
  const fake = delegated(t);
  // What a server from before #1225 left: two holders, a shell and its work.
  fake.group(`${SERVICE}/holders`, { "cgroup.procs": "50\n51\n60\n61\n62\n" });
  runs(fake, 50, HOLDER);
  runs(fake, 51, HOLDER);
  runs(fake, 60, ["-bash"]);
  runs(fake, 61, ["claude"], 300);
  // Naming the holder's file is not being a holder.
  runs(fake, 62, ["vim", HOLDER[1]]);
  const prepared = prepare(fake);
  assert.equal(read(fake, `${SERVICE}/holders/cgroup.procs`), "50\n51", "only session holders stay in holders/");
  assert.equal(read(fake, `${SERVICE}/workload/strays/cgroup.procs`), "60\n61\n62");
  assert.deepEqual(prepared.strays, [60, 61, 62]);
  assert.deepEqual(prepared.failures, []);
  assert.deepEqual([50, 51, 60, 61, 62].map((pid) => score(fake, pid)), [-500, -500, 0, 300, 0], "strays lose the holders' protection, and keep a raised score");

  // While one lives the group stays; once empty, the next start removes it.
  assert.deepEqual(prepare(fake).strays, []);
  assert.ok(existsSync(join(fake.mount, SERVICE, "workload/strays")));
  writeFileSync(join(fake.mount, SERVICE, "workload/strays/cgroup.procs"), "");
  prepare(fake);
  assert.ok(!existsSync(join(fake.mount, SERVICE, "workload/strays")));
});

// @covers server-resource-isolation: Only session holders stay in the holders group
test("a process in holders/ that cannot be identified or moved stays, and the rest still move", (t) => {
  const fake = delegated(t);
  fake.group(`${SERVICE}/holders`, { "cgroup.procs": "70\n71\n72\n73\n" });
  // 70 has no /proc entry; 71 is a zombie or a kernel thread, with none to read.
  runs(fake, 71, []);
  runs(fake, 72, ["sleep", "9"]);
  runs(fake, 73, ["sleep", "9"]);
  fake.fs.failOn = (path, data) => path.endsWith("/strays/cgroup.procs") && data === "72";
  // A child forked as its parent is moved inherits the parent's score then.
  const write = fake.fs.writeFile;
  let atMove;
  fake.fs.writeFile = (path, data) => {
    if (path.endsWith("/strays/cgroup.procs") && data === "73") atMove = score(fake, 73);
    write(path, data);
  };
  const prepared = prepare(fake);
  assert.equal(read(fake, `${SERVICE}/holders/cgroup.procs`), "70\n71\n72");
  assert.deepEqual(prepared.strays, [73]);
  assert.equal(atMove, 0, "the protection is gone before the move");
  assert.deepEqual(prepared.failures.map(({ path, code }) => [path.slice(fake.mount.length), code]), [[`${SERVICE}/workload/strays/cgroup.procs`, "EACCES"]], "reported once");
});

// @covers server-resource-isolation: The server and holders keep their memory under pressure
test("prepare reserves the memory of the server and its holders (#1224)", (t) => {
  const reserved = (fake) => Object.fromEntries(["server", "holders", "workload"].map((group) => [group, read(fake, `${SERVICE}/${group}/memory.min`)]));
  const large = delegated(t, { memTotalKb: 24 * 1024 * 1024 });
  prepare(large);
  assert.deepEqual(reserved(large), { server: String(2 * GiB), holders: String(GiB / 2), workload: "0" });

  // The unit's own limit counts, not only the host's memory.
  const limited = delegated(t, {}, { "memory.max": String(2 * GiB) });
  prepare(limited);
  assert.deepEqual(reserved(limited), { server: String(Math.floor(GiB / 5)), holders: String(Math.floor(GiB / 10)), workload: "0" });

  const unknown = delegated(t);
  rmSync(join(unknown.proc, "meminfo"));
  assert.equal(prepare(unknown).memoryProtected, false);
  assert.ok(!unknown.writes.some(([path]) => path.endsWith("memory.min")));
});

// @covers server-resource-isolation: The startup log says whether memory protection is granted
test("memory protection is granted only when every level above the server grants it", (t) => {
  const protectedWith = ({ slice, service, fail }) => {
    const fake = delegated(t, {}, service);
    fake.group("/system.slice", { "cgroup.subtree_control": "cpu io memory pids\n", ...slice });
    if (fail) fake.fs.failOn = (path) => path.endsWith("server/memory.min");
    return prepare(fake).memoryProtected;
  };
  const granted = { "memory.min": "2684354560\n" };
  assert.equal(protectedWith({ slice: granted, service: granted }), true);
  assert.equal(protectedWith({ slice: { "memory.min": "max\n" }, service: { "memory.min": "4096\n" } }), true);
  const preferred = { "memory.low": "2684354560\n" };
  assert.equal(protectedWith({ slice: preferred, service: granted }), false, "memory.low gives way when nothing else can be reclaimed");
  assert.equal(protectedWith({ slice: {}, service: granted }), false, "system.slice grants none");
  assert.equal(protectedWith({ slice: granted, service: {} }), false, "the service grants none");
  assert.equal(protectedWith({ slice: granted, service: granted, fail: true }), false, "the server's own did not take");
  const bare = fakeHost(t);
  assert.equal(memoryProtectionGranted(bare.host, join(bare.mount, "gone")), false, "unreadable is not granted");
});

// @covers server-resource-isolation: The server and holders get disk time ahead of the workload
test("io is weighted for the server and holders when it is delegated, and not missed when it is not", (t) => {
  const weights = { "io.weight": "default 100\n", "io.bfq.weight": "default 100\n" };
  const fake = delegated(t);
  for (const name of ["server", "holders", "workload"])
    fake.group(`${SERVICE}/${name}`, { ...weights, ...(name === "server" ? { "cgroup.procs": `${PID}\n` } : {}) });
  const prepared = prepare(fake);
  assert.deepEqual(prepared.failures, []);
  assert.deepEqual(prepared.controllers, ["cpu", "memory", "pids"], "io is not passed on below the workload");
  assert.deepEqual(fake.writes.filter(([path]) => /\/io\./.test(path)), [
    [`${SERVICE}/server/io.weight`, "1000"],
    [`${SERVICE}/server/io.bfq.weight`, "1000"],
    [`${SERVICE}/holders/io.weight`, "1000"],
    [`${SERVICE}/holders/io.bfq.weight`, "1000"],
  ]);
  assert.ok(!fake.writes.some(([path, data]) => data === "+io" && path !== `${SERVICE}/cgroup.subtree_control`));

  const without = delegated(t);
  writeFileSync(join(without.mount, "system.slice/cgroup.subtree_control"), "cpu memory pids\n");
  assert.deepEqual(prepare(without).failures, []);
  assert.ok(!without.writes.some(([path, data]) => data === "+io" || /\/io\./.test(path)));
});
