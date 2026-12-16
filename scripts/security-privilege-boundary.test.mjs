import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  RemoteConnectionManager,
  TerminalService,
  TerminalServiceError,
  WorkspaceStore,
  createInitialWorkspace,
  validateWorkspace,
} from "@terminay/server-core";

function fakePty() {
  const processes = [];
  return {
    processes,
    spawn() {
      const data = new Set();
      const exits = new Set();
      const process = {
        pid: 9000 + processes.length,
        writes: [],
        write(bytes) { this.writes.push(new Uint8Array(bytes)); },
        resize() {},
        kill() {},
        onData(listener) { data.add(listener); return () => data.delete(listener); },
        onExit(listener) { exits.add(listener); return () => exits.delete(listener); },
      };
      processes.push(process);
      return process;
    },
  };
}

const identity = Object.freeze({ serverId: "server-a", projectId: "project-a", sessionId: "session-a" });
const writeAuthorization = Object.freeze({ ...identity, scope: "write", clientId: "client-a" });

test("terminal operations reject forged server, project, and session identities", async () => {
  const pty = fakePty();
  const service = new TerminalService({ serverId: "server-a", ptyFactory: pty });
  const session = await service.createSession({ ...identity, cols: 80, rows: 24 });

  for (const forgedIdentity of [
    { ...identity, serverId: "server-b" },
    { ...identity, projectId: "project-b" },
    { ...identity, sessionId: "session-b" },
  ]) {
    assert.throws(
      () => service.subscribe(forgedIdentity, { authorization: { ...forgedIdentity, scope: "read" } }),
      (error) => error instanceof TerminalServiceError && error.code === "session_not_found" || error instanceof TerminalServiceError && error.code === "forbidden",
    );
  }

  for (const forgedAuthorization of [
    { ...writeAuthorization, serverId: "server-b" },
    { ...writeAuthorization, projectId: "project-b" },
    { ...writeAuthorization, sessionId: "session-b" },
  ]) {
    await assert.rejects(
      service.input(identity, "blocked", forgedAuthorization),
      (error) => error instanceof TerminalServiceError && error.code === "forbidden",
    );
  }

  await service.input(identity, "allowed", writeAuthorization);
  assert.equal(new TextDecoder().decode(pty.processes[0].writes[0]), "allowed");
  assert.equal(session.identity.serverId, "server-a");
  assert.equal(session.identity.projectId, "project-a");
  assert.equal(session.identity.sessionId, "session-a");
  await assert.rejects(
    service.createSession({ serverId: "server-b", projectId: "project-a", sessionId: "session-b", cols: 80, rows: 24 }),
    (error) => error instanceof TerminalServiceError && error.code === "forbidden",
  );
});

test("workspace views, projects, panels, and sessions cannot cross ownership boundaries", () => {
  const store = new WorkspaceStore(createInitialWorkspace("server-a"));
  const defaultViewId = store.state.viewOrder[0];
  assert.equal(store.apply({ commandId: "project-a", command: { type: "project.create", projectId: "project-a", viewId: defaultViewId, root: "/tmp/a", name: "A" } }).ok, true);
  assert.equal(store.apply({ commandId: "view-b", command: { type: "view.create", viewId: "view-b", name: "B" } }).ok, true);
  assert.equal(store.apply({ commandId: "project-b", command: { type: "project.create", projectId: "project-b", viewId: "view-b", root: "/tmp/b", name: "B" } }).ok, true);
  assert.equal(store.apply({ commandId: "session-a", command: { type: "terminal.create", sessionId: "session-a", projectId: "project-a", createdAt: 1 } }).ok, true);
  assert.equal(store.apply({ commandId: "panel-a", command: { type: "panel.create", panel: { id: "panel-a", projectId: "project-a", type: "terminal", sessionId: "session-a", createdAt: 1 } } }).ok, true);

  const crossProjectPanel = store.apply({
    commandId: "forged-panel",
    command: {
      type: "panel.create",
      panel: { id: "panel-forged", projectId: "project-b", type: "terminal", sessionId: "session-a", createdAt: 1 },
    },
  });
  assert.equal(crossProjectPanel.ok, false);
  assert.equal(store.state.panels["panel-forged"], undefined);

  // The committed state is frozen: a forged one is built from a copy of it.
  const crossServer = structuredClone(store.state);
  crossServer.views[defaultViewId] = { ...crossServer.views[defaultViewId], serverId: "server-b" };
  assert.throws(() => validateWorkspace(crossServer), /view crosses server boundary/);

  const crossView = structuredClone(store.state);
  crossView.projects["project-a"] = { ...crossView.projects["project-a"], viewId: "view-b" };
  assert.throws(() => validateWorkspace(crossView), /view\/project ownership mismatch|project crosses server\/view boundary/);

  const crossSession = structuredClone(store.state);
  crossSession.terminalSessions["session-a"] = { ...crossSession.terminalSessions["session-a"], projectId: "project-b" };
  assert.throws(() => validateWorkspace(crossSession), /terminal panel\/session ownership mismatch/);
});

test("remote admission binds server identity and revocation to exact devices", () => {
  let now = 100;
  const manager = new RemoteConnectionManager({
    serverId: "server-a",
    sessionOrigin: "https://session.example.test",
    now: () => now,
    maxPeers: 3,
  });
  manager.expose(1_000);
  const proof = (deviceId, ticketId, overrides = {}) => ({
    deviceId,
    ticketId,
    serverId: "server-a",
    sessionOrigin: "https://session.example.test",
    expiresAt: 900,
    authenticated: true,
    ...overrides,
  });

  const deviceA = manager.admit(proof("device-a", "ticket-a"));
  assert.throws(() => manager.admit(proof("device-b", "ticket-forged", { serverId: "server-b" })), /identity mismatch/);
  manager.revokeDevice("device-a");
  assert.throws(() => manager.send(deviceA.peerId, "application", new Uint8Array([1])), /not connected/);
  assert.throws(() => manager.admit(proof("device-a", "ticket-a-replay")), /revoked/);

  const deviceB = manager.admit(proof("device-b", "ticket-b"));
  assert.notEqual(deviceB.peerId, deviceA.peerId);
  manager.send(deviceB.peerId, "application", new Uint8Array([7]));
  assert.deepEqual([...manager.drain(deviceB.peerId, "application")], [new Uint8Array([7])]);
  now = 1_000;
  assert.equal(manager.exposure.state, "disabled");
});

test("a direct origin never becomes an HTTPS fetch target for device endpoints", async () => {
  const { build } = await import("esbuild");
  const { mkdtemp, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { fileURLToPath, pathToFileURL } = await import("node:url");

  const directory = await mkdtemp(join(tmpdir(), "terminay-direct-boundary-"));
  try {
    const outfile = join(directory, "desktopPairing.mjs");
    await build({
      alias: {
        "@terminay/protocol": fileURLToPath(new URL("../packages/protocol/src/index.ts", import.meta.url)),
      },
      banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
      bundle: true,
      entryPoints: ["electron/remote/desktopPairing.ts"],
      format: "esm",
      logLevel: "silent",
      outfile,
      platform: "node",
      target: "node20",
    });
    const { establishDesktopDevicePairing, resolveDesktopPairingTarget } = await import(pathToFileURL(outfile).href);

    const directUrl = `https://box.example.test:8443/v1/?hostName=Box#${"a".repeat(43)}`;
    assert.equal(resolveDesktopPairingTarget(directUrl).kind, "direct");

    // ADR-0013: credentials cross transport-authenticated data channels only.
    // A direct endpoint is an HTTPS origin, so this proves that being one does
    // not make it an enrollment endpoint: no request is issued at all.
    const requested = [];
    await assert.rejects(() => establishDesktopDevicePairing({
      deviceName: "Terminay Desktop",
      pairingUrl: directUrl,
      async fetch(input) {
        requested.push(input);
        throw new Error("must not fetch");
      },
      store: {
        createDeviceKey() { throw new Error("must not allocate a device key over HTTPS"); },
        async saveDeviceIdentity() { throw new Error("must not store"); },
      },
      hosted: { webrtcRuntimeRoot: undefined },
    }), /WebRTC runtime directory is unavailable/u);
    assert.deepEqual(requested, []);

    // The only HTTPS enrollment path that exists remains the same-machine
    // loopback one, and it is not reachable from a direct origin.
    const pairing = await readFile(new URL("../electron/remote/desktopPairing.ts", import.meta.url), "utf8");
    const httpEnrollment = pairing.slice(pairing.indexOf("const fetchImplementation"));
    assert.match(httpEnrollment, /target\.bootstrap/u, "the HTTPS path is reached only by a loopback target");
    assert.doesNotMatch(httpEnrollment, /kind === 'direct'/u);
    assert.match(
      pairing,
      /if \(target\.kind === 'hosted' \|\| target\.kind === 'direct'\)/u,
      "a direct target must return on the authenticated-channel path before any fetch",
    );
  } finally {
    await rm(directory, { force: true, recursive: true });
  }
});

test("server UI host keeps privileged navigation and browser permissions denied", async () => {
  const host = await readFile(new URL("../electron/serverUiHost.ts", import.meta.url), "utf8");
  assert.match(host, /contextIsolation:\s*true/);
  assert.match(host, /nodeIntegration:\s*false/);
  assert.match(host, /sandbox:\s*true/);
  assert.match(host, /webSecurity:\s*true/);
  assert.match(host, /allowRunningInsecureContent:\s*false/);
  assert.match(host, /setWindowOpenHandler\(\(\) => \(\{ action: 'deny' \}\)\)/);
  assert.match(
    host,
    /const denyWebviewAttachment = \(event: Event\) => \{\s*event\.preventDefault\(\);\s*\};/,
  );
  assert.match(
    host,
    /\.on\('will-attach-webview', denyWebviewAttachment\)/,
  );
  assert.match(
    host,
    /const restrictFrameNavigation = \([\s\S]*?isAllowedNavigation\(event\.url, expectedOrigin, allowedFileRoot\)/,
  );
  assert.match(
    host,
    /\.on\('will-frame-navigate', restrictFrameNavigation\)/,
  );
  assert.match(
    host,
    /const restrictNavigation = \([\s\S]*?isAllowedNavigation\(target, expectedOrigin, allowedFileRoot\)/,
  );
  assert.match(host, /\.on\('will-navigate', restrictNavigation\)/);
  assert.match(
    host,
    /const restrictRedirect = \([\s\S]*?isAllowedNavigation\(target, expectedOrigin, allowedFileRoot\)/,
  );
  assert.match(host, /\.on\('will-redirect', restrictRedirect\)/);
  assert.match(host, /item\.cancel\(\)/);
  // The Session owns its permission policy; binding never sets or clears it.
  assert.match(host, /secureSessionPermissions\(targetSession\)/);
  assert.doesNotMatch(host, /setPermission(Check|Request)Handler/);
  const desktopMain = await readFile(new URL("../electron/main.ts", import.meta.url), "utf8");
  assert.match(desktopMain, /const allowPrimaryWindowPermission = trustedAudioCapturePolicy\(/);
  assert.match(desktopMain, /secureSession\(contents\.session, allowPrimaryWindowPermission\)/);
  assert.doesNotMatch(desktopMain, /setPermission(Check|Request)Handler/);
});

test("Import & export bundles reach disk only through the Desktop save dialog", async () => {
  const main = await readFile(new URL("../electron/main.ts", import.meta.url), "utf8");
  const start = main.indexOf("async function saveImportExportBundle(");
  assert.ok(start >= 0, "the bundle save handler exists");
  const body = main.slice(start, main.indexOf("\n}\n", start));
  // The destination is the user's choice; the renderer's name is only a default.
  assert.match(body, /dialog\.showSaveDialog\(/);
  assert.match(body, /defaultPath: path\.basename\(action\.filename\)/);
  assert.match(body, /TERMINAY_BUNDLE_SAVE_MAX_BYTES/);
  assert.doesNotMatch(body, /writeFile\(action\./);
  assert.match(main, /case 'import-export\.bundle\.save':\n\s*return saveImportExportBundle\(window, action\);/);
});

// @covers file-viewer: Saving keeps the file's mode
test("Desktop's single-payload saves write through the shared atomic helper", async () => {
  const main = await readFile(new URL("../electron/main.ts", import.meta.url), "utf8");
  const body = (name) => {
    const start = main.indexOf(`async function ${name}(`);
    assert.ok(start >= 0, `${name} exists`);
    return main.slice(start, main.indexOf("\n}\n", start));
  };
  // ADR-0204: a fixed-length temporary name and the replaced file's mode.
  assert.match(body("savePreviewDownload"), /await writeFileAtomically\(result\.filePath, bytes\);/);
  // A bundle holds item content as plain text and stays owner-only.
  assert.match(body("saveImportExportBundle"), /await writeFileAtomically\(result\.filePath, bytes, \{ mode: 0o600 \}\);/);
  // No temporary name in Desktop's main process embeds a destination's name.
  assert.doesNotMatch(main, /`\.\$\{path\.basename\([^`]*\.(download|tmp)`/);
});

test("server UI host honours only a known path quoting from the renderer, and Desktop quotes clipboard paths with it", async () => {
  const host = await readFile(new URL("../electron/serverUiHost.ts", import.meta.url), "utf8");
  // ADR-0190: renderer input to the clipboard read is narrowed to the known
  // quotings; anything else is POSIX.
  assert.match(
    host,
    /SERVER_UI_READ_TERMINAL_CLIPBOARD_CHANNEL,\s*async \(event, pathQuoting: unknown\) => \{[\s\S]*?consumeClipboardRead\(binding\);[\s\S]*?binding\.readTerminalClipboard\?\.\(\s*terminalPathQuotingOrPosix\(pathQuoting\),?\s*\)/,
  );
  const main = await readFile(new URL("../electron/main.ts", import.meta.url), "utf8");
  assert.doesNotMatch(main, /function shellEscapePath/);
  // The Local paste is resolved in its own module: quoted for the shell, and
  // refused before quoting when a copied path holds a control character (#1137).
  assert.match(main, /return readTerminalClipboardPaste\(\s*\{[\s\S]*?\},\s*pathQuoting,?\s*\)/);
  const paste = await readFile(new URL("../electron/terminalClipboardPaste.ts", import.meta.url), "utf8");
  assert.match(paste, /if \(filePaths\.some\(hasTerminalControlCharacters\)\) return REFUSED;\s*return filePaths\s*\.map\(\(path\) => quoteTerminalPath\(path, pathQuoting\)\)/);
  assert.match(paste, /quoteTerminalPath\(imagePath, pathQuoting\)/);
  // The preload passes a refusal on as a refusal, and anything else that is
  // not text as nothing, so the server UI never sees Desktop's raw result.
  const preload = await readFile(new URL("../electron/serverUiPreload.ts", import.meta.url), "utf8");
  assert.match(
    preload,
    /READ_TERMINAL_CLIPBOARD,[\s\S]{0,120}?\);\s*if \(isTerminalClipboardRefusal\(result\)\) return \{ kind: 'refused' \};\s*return typeof result === 'string' \? result : '';/,
  );
});
