import assert from "node:assert/strict";
import test from "node:test";
import {
  OrderedEventJournal,
  ServerSettingsRepository,
  ShellProfileCatalogueService,
  ShellProfileDiscoveryService,
  WorkspaceStore,
  createInitialWorkspace,
  createServerCoreComposition,
  resetStreamDiagnostics,
  setStreamDiagnosticsVerbose,
  streamDiagnosticHistory,
} from "../dist/index.js";

/**
 * The shell-profile catalogue, the canonical launch resolver, and the PTY
 * service composed the way a server composes them: a real settings repository,
 * a real catalogue and discovery service over a fake host, and a fake PTY
 * factory that records exactly what it was asked to spawn.
 */

const LAUNCH_SECRET = "launch-secret-value-7f3a";
const PROFILE_SECRET = "profile-secret-value-91c2";

function createPtyFactory() {
  const spawns = [];
  return {
    spawns,
    spawn(options) {
      const process = {
        pid: 9100 + spawns.length,
        killed: false,
        write() {},
        resize() {},
        kill() {
          process.killed = true;
        },
        onData() {
          return () => {};
        },
        onExit() {
          return () => {};
        },
      };
      spawns.push({ options, process });
      return process;
    },
  };
}

async function server({
  serverId = "server-a",
  installed = ["/bin/bash", "/usr/bin/fish"],
  directories,
  shellHost,
  systemDefaultStartupMode,
} = {}) {
  let persisted;
  const settings = new ServerSettingsRepository({ load: async () => persisted, commit: async (state) => { persisted = structuredClone(state); } });
  await settings.load();
  const host = { installed: new Set(installed), gate: undefined };
  const discovery = new ShellProfileDiscoveryService(shellHost ?? {
    platform: "linux",
    accountShell: "/bin/bash",
    readEtcShells: async () => "/bin/bash\n/usr/bin/fish\n",
    probeExecutable: async (candidate) => {
      if (host.gate !== undefined) {
        host.gate.entered();
        await host.gate.released;
      }
      return host.installed.has(candidate) ? candidate : null;
    },
  });
  const workspace = new WorkspaceStore(createInitialWorkspace(serverId));
  const profiles = new ShellProfileCatalogueService({
    settings,
    discovery,
    projectReferences: (profileId) => Object.values(workspace.state.projects).filter((project) => project.defaultShellProfileId === profileId).map((project) => project.id),
  });
  const known = directories ?? { "/project": "/project", "/project/link": "/real/target", "/real/target": "/real/target", "/second": "/second", "/home": "/home" };
  const pty = createPtyFactory();
  const eventJournal = new OrderedEventJournal();
  const composition = createServerCoreComposition({
    serverId,
    serverVersion: "1.0.0",
    capabilities: [],
    ptyFactory: pty,
    workspace,
    eventJournal,
    terminalProfiles: profiles,
    terminalSystemDefaultStartupMode: systemDefaultStartupMode,
    terminalLaunchPathAuthority: {
      canonicalDirectory: async (value) => known[value] ?? null,
      homeDirectory: async () => "/home",
      isRoot: (value) => value === "/",
    },
    terminalLaunchEnvironment: { PATH: "/usr/bin:/bin", LAUNCH_TOKEN: LAUNCH_SECRET },
  });
  const viewId = workspace.state.viewOrder[0];
  composition.workspaceOperations.applyHostCommand("h0", { type: "project.create", projectId: "project-a", viewId, root: "/project", name: "A" });
  let serial = 0;
  const context = (connectionId = "connection-a") => ({ authScope: "write", clientId: "client-a", connectionId, signal: new AbortController().signal });
  const create = (payload = {}, connectionId) =>
    composition.operations.commands.get("terminal.create")({
      body: new Uint8Array(),
      context: context(connectionId),
      envelope: { commandId: `create-${++serial}`, operation: "terminal.create", payload: { projectId: "project-a", cols: 80, rows: 24, ...payload } },
    });
  const panelOf = (sessionId) => Object.values(workspace.state.panels).find((panel) => panel.type === "terminal" && panel.sessionId === sessionId);
  const catalogue = () => profiles.catalogue();
  const customId = async (name) => (await catalogue()).entries.find((entry) => entry.kind === "custom" && entry.name === name)?.id;
  const addCustom = async (name, executable, environment = {}) => {
    await profiles.create({ id: `profile:${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name, target: { kind: "executable", executable }, args: [], startupMode: "default", environment }, settings.revision);
    return customId(name);
  };
  return { serverId, settings, profiles, discovery, host, workspace, pty, eventJournal, composition, create, panelOf, catalogue, addCustom, viewId };
}

const unwrap = (answer) => answer.result ?? answer;

// @covers shell-profiles-and-terminal-launch: System default platform policy
// @covers shell-profiles-and-terminal-launch: Launch targets
test("macOS System default keeps the alias and the shell family's login arguments", async () => {
  const alias = "/opt/bin/account-shell";
  const s = await server({
    shellHost: {
      platform: "darwin",
      accountShell: alias,
      readEtcShells: () => "/bin/bash\n",
      probeExecutable: (candidate) => [alias, "/bin/bash"].includes(candidate) ? "/bin/bash" : null,
    },
    systemDefaultStartupMode: "login",
  });
  await s.create();

  assert.equal(s.pty.spawns[0].options.shellPath, alias);
  assert.deepEqual(s.pty.spawns[0].options.args, ["-l"]);

  const discovered = (await s.catalogue()).entries.find((entry) => entry.kind === "discovered");
  assert.equal(discovered.name, "account-shell");
  await s.create({ profileId: discovered.id });
  assert.equal(s.pty.spawns[1].options.shellPath, alias);
  assert.deepEqual(s.pty.spawns[1].options.args, []);
});

// @covers shell-profiles-and-terminal-launch: Final working-directory validation before spawn
test("the working directory reported by creation and kept in session metadata is the one the PTY received", async () => {
  const s = await server();
  const created = unwrap(await s.create({ cwd: "/project/link" }));
  assert.equal(s.pty.spawns.length, 1);
  const spawnedCwd = s.pty.spawns[0].options.cwd;
  // The requested path is canonicalized before spawn, not passed through.
  assert.equal(spawnedCwd, "/real/target");
  assert.equal(created.cwd, spawnedCwd);
  assert.equal(s.composition.terminal.getSession(created.sessionId).cwd, spawnedCwd);
  assert.equal(s.panelOf(created.sessionId).cwd, spawnedCwd);

  // A directory that fails final validation spawns nothing.
  await assert.rejects(s.create({ cwd: "/gone" }), (error) => error.code === "invalid_cwd");
  assert.equal(s.pty.spawns.length, 1);
});

// @covers shell-profiles-and-terminal-launch: Single launch boundary for every creation route
// @covers shell-profiles-and-terminal-launch: Shell profile non-goals
test("new tab, split, new project, and one-off creation resolve through one boundary, and changes reach only new terminals", async () => {
  const s = await server();
  const tab = unwrap(await s.create());
  const split = unwrap(await s.create({ activePanelId: s.panelOf(tab.sessionId).id }));
  s.composition.workspaceOperations.applyHostCommand("h1", { type: "project.create", projectId: "project-b", viewId: s.viewId, root: "/second", name: "B" });
  const newProject = unwrap(await s.create({ projectId: "project-b" }));
  const fishId = await s.addCustom("Fish custom", "/usr/bin/fish");
  const oneOff = unwrap(await s.create({ profileId: fishId }));
  assert.deepEqual(
    [tab, split, newProject, oneOff].map((entry) => [entry.launch.profileId, entry.cwd]),
    [["system", "/project"], ["system", "/project"], ["system", "/second"], [fishId, "/project"]],
  );
  assert.deepEqual(s.pty.spawns.map((entry) => entry.options.shellPath), ["/bin/bash", "/bin/bash", "/bin/bash", "/usr/bin/fish"]);

  // Change the server default and the working-directory policy.
  await s.profiles.setDefault(fishId, s.settings.revision);
  await s.profiles.setCwdPolicy("home", s.settings.revision);
  const after = unwrap(await s.create());
  assert.equal(after.launch.profileId, fishId);
  assert.equal(after.cwd, "/home");
  assert.equal(s.pty.spawns.at(-1).options.shellPath, "/usr/bin/fish");

  // Existing sessions keep their shell and directory; nothing was respawned.
  assert.equal(s.pty.spawns.length, 5);
  for (const earlier of [tab, split, newProject]) {
    const session = s.composition.terminal.getSession(earlier.sessionId);
    assert.equal(session.status, "running");
    assert.equal(session.launch.profileId, "system");
    assert.equal(session.cwd, earlier.cwd);
  }
  assert.equal(s.pty.spawns.some((entry) => entry.process.killed), false);
});

// @covers shell-profiles-and-terminal-launch: Canonical launch resolution snapshot
test("a profile mutation committed while a launch is resolving affects only the next terminal", async () => {
  const s = await server();
  const fishId = await s.addCustom("Fish custom", "/usr/bin/fish");
  const revisionAtLaunch = s.settings.revision;
  let entered;
  let release;
  s.host.gate = { entered: () => entered(), released: new Promise((resolve) => { release = resolve; }) };
  const enteredOnce = new Promise((resolve) => { entered = resolve; });
  const pending = s.create();
  await enteredOnce;
  // The launch has taken its settings snapshot and is now discovering shells.
  await s.profiles.setDefault(fishId, s.settings.revision);
  s.host.gate = undefined;
  release();
  const first = unwrap(await pending);
  assert.deepEqual(
    [first.launch.profileId, first.launch.settingsRevision, s.pty.spawns[0].options.shellPath],
    ["system", revisionAtLaunch, "/bin/bash"],
  );
  const next = unwrap(await s.create());
  assert.deepEqual(
    [next.launch.profileId, next.launch.settingsRevision, s.pty.spawns[1].options.shellPath],
    [fishId, s.settings.revision, "/usr/bin/fish"],
  );
});

// @covers shell-profiles-and-terminal-launch: Session metadata retention and environment redaction
test("session metadata keeps what was resolved and no launch environment value leaves the PTY spawn", async () => {
  resetStreamDiagnostics();
  setStreamDiagnosticsVerbose(true);
  try {
    const s = await server();
    const secretProfile = await s.addCustom("Secret env", "/usr/bin/fish", { FEATURE_FLAG: PROFILE_SECRET });
    await s.profiles.setDefault(secretProfile, s.settings.revision);
    const created = unwrap(await s.create());
    // The PTY did receive the environment...
    assert.equal(s.pty.spawns[0].options.env.FEATURE_FLAG, PROFILE_SECRET);
    assert.equal(s.pty.spawns[0].options.env.LAUNCH_TOKEN, LAUNCH_SECRET);
    const resolved = { ...created.launch };

    // ...and the session still records what was resolved after the profile
    // and default change.
    await s.profiles.setDefault("system", s.settings.revision);
    await s.profiles.update({ id: secretProfile, name: "Renamed", target: { kind: "executable", executable: "/bin/bash" }, args: [], startupMode: "default", environment: {} }, s.settings.revision);
    const session = s.composition.terminal.getSession(created.sessionId);
    assert.deepEqual(session.launch, resolved);
    assert.deepEqual(
      [session.launch.profileId, session.launch.profileName, session.launch.targetSummary, session.launch.pathQuoting, session.cwd, session.createdAt],
      [secretProfile, "Secret env", "fish", "fish", "/project", created.createdAt],
    );
    assert.deepEqual(s.workspace.state.terminalSessions[created.sessionId].launch, resolved);

    // A failed launch produces an error report.
    s.host.installed.delete("/usr/bin/fish");
    await s.profiles.update({ id: secretProfile, name: "Gone", target: { kind: "executable", executable: "/usr/bin/fish" }, args: [], startupMode: "default", environment: { FEATURE_FLAG: PROFILE_SECRET } }, s.settings.revision).catch(() => {});
    let failure;
    await s.create({ profileId: secretProfile }).catch((error) => { failure = error; });
    assert.ok(failure !== undefined);

    const surfaces = {
      result: created,
      snapshot: session,
      workspace: s.workspace.state,
      events: await s.eventJournal.replay(0),
      diagnostics: streamDiagnosticHistory(),
      error: { message: failure.message, code: failure.code, details: failure.details },
    };
    for (const [surface, value] of Object.entries(surfaces)) {
      const text = JSON.stringify(value);
      assert.equal(text.includes(PROFILE_SECRET), false, `${surface} carries a profile environment value`);
      assert.equal(text.includes(LAUNCH_SECRET), false, `${surface} carries a launch environment value`);
    }
  } finally {
    setStreamDiagnosticsVerbose(false);
    resetStreamDiagnostics();
  }
});

// @covers shell-profiles-and-terminal-launch: Profile catalogue composition
test("an unconfigured server offers an undeletable System default and launches from it", async () => {
  const s = await server();
  const catalogue = await s.catalogue();
  assert.equal(catalogue.defaultProfileId, "system");
  const system = catalogue.entries.find((entry) => entry.id === "system");
  assert.deepEqual([system.kind, system.readOnly, system.availability.available], ["system", true, true]);
  assert.ok(catalogue.entries.some((entry) => entry.kind === "discovered"));

  await assert.rejects(s.profiles.delete("system", s.settings.revision));
  // Still rejected when it is no longer the server default.
  const fishId = await s.addCustom("Fish custom", "/usr/bin/fish");
  await s.profiles.setDefault(fishId, s.settings.revision);
  await assert.rejects(s.profiles.delete("system", s.settings.revision));
  assert.ok((await s.catalogue()).entries.some((entry) => entry.id === "system"));

  const fresh = await server();
  const created = unwrap(await fresh.create());
  assert.equal(created.launch.profileId, "system");
  assert.equal(fresh.pty.spawns[0].options.shellPath, "/bin/bash");
});

// @covers shell-profiles-and-terminal-launch: Discovered profile metadata, copying, and availability
test("a copied discovered profile is independent, and a custom profile whose target vanishes is kept as unavailable", async () => {
  const s = await server();
  const discovered = (await s.catalogue()).entries.filter((entry) => entry.kind === "discovered");
  for (const entry of discovered) {
    assert.equal(entry.readOnly, true);
    assert.equal(typeof entry.source, "string");
    assert.equal(entry.availability.available, true);
  }
  const fish = discovered.find((entry) => entry.target.executable === "/usr/bin/fish");
  await s.profiles.create({ id: "profile:fish-copy", name: "Fish copy", target: fish.target, args: [...fish.args], startupMode: fish.startupMode, environment: {} }, s.settings.revision);
  const copyId = (await s.catalogue()).entries.find((entry) => entry.name === "Fish copy").id;
  assert.notEqual(copyId, fish.id);
  await s.profiles.update({ id: copyId, name: "Fish copy", target: fish.target, args: ["-i"], startupMode: "default", environment: {} }, s.settings.revision);
  const afterEdit = await s.catalogue();
  const copy = afterEdit.entries.find((entry) => entry.id === copyId);
  assert.deepEqual([copy.kind, copy.readOnly, copy.argumentCount], ["custom", false, 1]);
  assert.deepEqual(afterEdit.entries.find((entry) => entry.id === fish.id).args, []);

  s.host.installed.delete("/usr/bin/fish");
  const after = await s.catalogue();
  const retained = after.entries.find((entry) => entry.id === copyId);
  assert.ok(retained !== undefined);
  assert.equal(retained.availability.available, false);
});

// @covers shell-profiles-and-terminal-launch: Shell discovery
test("refreshing discovery after a shell disappears rewrites no custom profile or default", async () => {
  const s = await server();
  const fishId = await s.addCustom("Fish custom", "/usr/bin/fish");
  await s.profiles.setDefault(fishId, s.settings.revision);
  const before = structuredClone(s.settings.snapshot().settings.shellProfiles);
  const revision = s.settings.revision;

  s.host.installed.delete("/usr/bin/fish");
  const refreshed = await s.catalogue();
  // Discovery only reports what this host can run.
  assert.equal(refreshed.entries.some((entry) => entry.kind === "discovered" && entry.target.executable === "/usr/bin/fish" && entry.availability.available), false);
  assert.equal(refreshed.entries.find((entry) => entry.id === fishId).availability.available, false);
  assert.equal(refreshed.defaultProfileId, fishId);
  assert.deepEqual(s.settings.snapshot().settings.shellProfiles, before);
  assert.equal(s.settings.revision, revision);
});

// @covers shell-profiles-and-terminal-launch: Resetting shell profiles
test("resetting shell profiles restores System default and the default policy without touching running terminals", async () => {
  const s = await server();
  const fishId = await s.addCustom("Fish custom", "/usr/bin/fish");
  await s.profiles.setDefault(fishId, s.settings.revision);
  await s.profiles.setCwdPolicy("home", s.settings.revision);
  const running = unwrap(await s.create());
  assert.equal(running.launch.profileId, fishId);

  await s.profiles.reset(s.settings.revision);
  const catalogue = await s.catalogue();
  assert.deepEqual([catalogue.defaultProfileId, catalogue.cwdPolicy], ["system", "current"]);
  assert.equal(catalogue.entries.some((entry) => entry.kind === "custom"), false);

  assert.equal(s.pty.spawns.length, 1);
  assert.equal(s.pty.spawns[0].process.killed, false);
  const session = s.composition.terminal.getSession(running.sessionId);
  assert.deepEqual([session.status, session.launch.profileId, session.cwd], ["running", fishId, "/home"]);
});

// @covers shell-profiles-and-terminal-launch: Server-scoped catalogues and defaults
// @covers shell-profiles-and-terminal-launch: Shell profile non-goals
test("each server resolves only its own catalogue and another server's profile is refused", async () => {
  const a = await server({ serverId: "server-a" });
  const b = await server({ serverId: "server-b", installed: ["/bin/bash"] });
  const localOnly = await a.addCustom("Fish custom", "/usr/bin/fish");
  // Server A resolves its own profile normally.
  const own = unwrap(await a.create({ profileId: localOnly }));
  assert.equal(own.launch.profileId, localOnly);

  // Server B never sees A's profile and refuses it, before and after reconnect.
  assert.equal((await b.catalogue()).entries.some((entry) => entry.id === localOnly), false);
  const panelsBefore = structuredClone(b.workspace.state.panels);
  await assert.rejects(b.create({ profileId: localOnly }, "connection-a"));
  await assert.rejects(b.create({ profileId: localOnly }, "connection-reconnected"));
  assert.equal(b.pty.spawns.length, 0);
  assert.deepEqual(b.workspace.state.panels, panelsBefore);

  // A launch identity for another server is refused by the resolver itself.
  await assert.rejects(
    b.composition.terminalLaunchResolver.resolve({ identity: { serverId: "server-a", projectId: "project-a", sessionId: "s" }, explicitProfileId: "system", cols: 80, rows: 24 }),
    (error) => error.code === "forbidden",
  );
});
