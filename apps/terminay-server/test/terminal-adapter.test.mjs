import assert from "node:assert/strict";
import test from "node:test";
import {
  TerminalActivityService,
  TerminalPresentationCheckpointAuthority,
  TerminalService,
  WorkspaceRepository,
} from "@terminay/server-core";
import { createServerTerminalControlAdapter, createTerminalControlAdapter } from "../dist/index.js";

function createPtyFactory() {
  const processes = [];
  return {
    processes,
    spawn(options) {
      const dataListeners = new Set();
      const exitListeners = new Set();
      const process = {
        pid: 9000 + processes.length,
        options,
        writes: [],
        kills: [],
        write(bytes) {
          this.writes.push(new Uint8Array(bytes));
        },
        resize() {},
        kill(signal) {
          this.kills.push(signal);
        },
        onData(listener) {
          dataListeners.add(listener);
          return () => dataListeners.delete(listener);
        },
        onExit(listener) {
          exitListeners.add(listener);
          return () => exitListeners.delete(listener);
        },
        emitData(value) {
          const bytes = typeof value === "string" ? new TextEncoder().encode(value) : value;
          for (const listener of dataListeners) listener(bytes);
        },
        emitExit(exit = {}) {
          for (const listener of exitListeners) listener(exit);
        },
      };
      processes.push(process);
      return process;
    },
  };
}

function context() {
  return {
    terminalSessionId: "caller",
    projectId: "project-a",
    scope: "write",
    connectionId: "local",
    requestId: "request",
    signal: new AbortController().signal,
  };
}

function createLaunchResolver(options = {}) {
  const intents = [];
  return {
    intents,
    async resolve(intent) {
      intents.push(intent);
      return {
        identity: intent.identity,
        workspaceRevision: 1,
        settingsRevision: 1,
        profile: {
          id: "system",
          revision: 1,
          name: "System default",
          targetSummary: "/bin/test-shell",
        },
        shellPath: "/bin/test-shell",
        args: ["--login"],
        cwd: options.cwd ?? intent.explicitCwd ?? "/resolved/project",
        env: { TERM: "xterm-256color" },
        cols: intent.cols,
        rows: intent.rows,
        createdAt: 123,
      };
    },
  };
}

// @covers mcp-server: Project-scoped MCP terminal control
test("server terminal adapter wires bounded PTY operations to implicit project scope", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "sibling", "split", "opened"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
  });
  const activity = new TerminalActivityService({ serverId: "server-a" });
  const caller = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  const sibling = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  activity.register({
    serverId: "server-a",
    projectId: "project-a",
    sessionId: caller.sessionId,
  });
  activity.register({
    serverId: "server-a",
    projectId: "project-a",
    sessionId: sibling.sessionId,
  });
  const layoutCalls = [];
  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
    activity,
    renameTerminal: (params) => {
      layoutCalls.push(["rename", params]);
      return { renamed: params.name };
    },
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const request = (id, op, params) => dispatch({ id, version: 1, op, params }, { ...context(), requestId: id });

  const listed = await request("list", "list_terminals", {});
  assert.equal(listed.terminals.length, 2);
  assert.deepEqual(Object.keys(listed.terminals[0]).filter((key) => ["terminal", "status", "output_position", "replay_from"].includes(key)).sort(), ["output_position", "replay_from", "status", "terminal"]);
  pty.processes[1].emitData("line one\nline two\n");
  assert.deepEqual(await request("read", "read_terminal", { terminal: "sibling", format: "raw", max_bytes: 64 }), {
    terminal: "sibling",
    format: "raw",
    encoding: "base64",
    output: Buffer.from("line one\nline two\n").toString("base64"),
    from: 0,
    next: 18,
    replay_from: 0,
    output_position: 18,
    history_lost: false,
    truncated_tail: false,
  });

  const written = await request("write", "write_terminal", {
    terminal: "sibling",
    text: "echo ok",
    submit: true,
  });
  assert.equal(written.submitted, true);
  // Enter is its own write, so a full-screen agent reads it as a key press.
  assert.deepEqual(pty.processes[1].writes.map((bytes) => new TextDecoder().decode(bytes)), ["echo ok", "\r"]);
  assert.deepEqual(await request("run", "run_command", {
    terminal: "sibling",
    command: "printf ok",
  }), {
    terminal: "sibling",
    command_id: "run",
    from: 18,
    submitted_bytes: Buffer.byteLength("printf ok\r", "utf8"),
    submitted: true,
    bracketed: false,
  });
  assert.deepEqual(pty.processes[1].writes.slice(2).map((bytes) => new TextDecoder().decode(bytes)), ["printf ok", "\r"]);
  const status = await request("status", "get_terminal_status", { terminal: "sibling" });
  assert.equal(status.status, "running");
  assert.equal(status.output_position, 18);
  assert.equal(status.replay_from, 0);
  // With no client to show it on, focusing reports that rather than succeeding.
  const focused = await request("focus", "focus_terminal", { terminal: "sibling" });
  assert.equal(focused.ok, false);
  assert.equal(focused.error.code, "unsupported_op");
  assert.deepEqual(
    await request("rename", "rename_terminal", {
      terminal: "sibling",
      name: "Worker",
    }),
    { renamed: "Worker" },
  );
  // Splitting opens exactly one terminal; with no client to place it on, it
  // says it was not placed instead of claiming a split.
  const before = terminal.listSessions().length;
  assert.deepEqual(
    await request("split", "split_terminal", {
      terminal: "sibling",
      direction: "below",
    }),
    {
      terminal: "split",
      projectId: "project-a",
      status: "running",
      beside: "sibling",
      opened: 1,
      placed: false,
      reason: "This host cannot place terminals in a window.",
    },
  );
  assert.equal(terminal.listSessions().length, before + 1);
  assert.equal(layoutCalls.length, 1);
  assert.deepEqual(await request("open", "open_terminal", { name: "New" }), {
    terminal: "opened",
    projectId: "project-a",
    status: "running",
  });
  // keep_tab must be a boolean; a bad one ends nothing.
  assert.equal(
    (await request("close-bad", "close_terminal", { terminal: "sibling", keep_tab: "yes" })).error.code,
    "bad_request",
  );
  assert.deepEqual(pty.processes[1].kills, []);
  // Without a workspace there is no tab to keep.
  assert.deepEqual(await request("close", "close_terminal", { terminal: "sibling" }), {
    terminal: "sibling",
    closed: true,
    tab_kept: false,
  });
  assert.deepEqual(pty.processes[1].kills, [undefined]);

  const otherProject = await terminal.createSession({
    projectId: "project-b",
    cols: 80,
    rows: 24,
    sessionId: "other",
  });
  assert.equal(otherProject.projectId, "project-b");
  const denied = await request("cross", "read_terminal", { terminal: "other" });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, "terminal_not_found");
});

// @covers mcp-server: Raw response payload and fields
test("server terminal adapter returns lossless Base64 raw pages and truthful retention metadata", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    maxReplayBytes: 64,
    generateSessionId: (() => {
      const ids = ["caller", "sibling"];
      return () => ids.shift();
    })(),
  });
  await terminal.createSession({ projectId: "project-a", cols: 8, rows: 3 });
  await terminal.createSession({ projectId: "project-a", cols: 8, rows: 3 });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver(), maxReadBytes: 8 }),
  });
  const request = (id, params) => dispatch(
    { id, version: 1, op: "read_terminal", params },
    { ...context(), requestId: id },
  );
  const bytes = new Uint8Array([0, 255, 0x1b, 0x5b, 0x33, 0x31, 0x6d, 0xce, 0xb1]);
  pty.processes[1].emitData(bytes);

  const first = await request("raw-one", { terminal: "sibling", format: "raw", max_bytes: 8 });
  assert.equal(first.encoding, "base64");
  assert.deepEqual([...Buffer.from(first.output, "base64")], [...bytes.slice(0, 6)]);
  assert.deepEqual(
    { from: first.from, next: first.next, truncated: first.truncated_tail, lost: first.history_lost },
    { from: 0, next: 6, truncated: true, lost: false },
  );
  const second = await request("raw-two", { terminal: "sibling", format: "raw", max_bytes: 8, after: first.next });
  assert.deepEqual([...Buffer.from(second.output, "base64")], [...bytes.slice(6)]);
  assert.deepEqual(
    { from: second.from, next: second.next, truncated: second.truncated_tail },
    { from: 6, next: bytes.byteLength, truncated: false },
  );

  // A one-byte representation budget cannot contain a complete Base64
  // quantum. It remains a valid, empty, forward-pageable response.
  const tooSmall = await request("raw-small", { terminal: "sibling", format: "raw", max_bytes: 1, after: 0 });
  assert.deepEqual(
    { output: tooSmall.output, from: tooSmall.from, next: tooSmall.next, truncated: tooSmall.truncated_tail },
    { output: "", from: 0, next: 0, truncated: true },
  );
});

// @covers mcp-server: Raw output range reads
test("server terminal adapter distinguishes raw history loss from tail pagination", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    maxReplayBytes: 6,
    generateSessionId: () => "caller",
  });
  await terminal.createSession({ projectId: "project-a", sessionId: "caller", cols: 8, rows: 3 });
  pty.processes[0].emitData("first");
  pty.processes[0].emitData("second");
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver(), maxReadBytes: 8 }),
  });
  const result = await dispatch(
    { id: "stale", version: 1, op: "read_terminal", params: { terminal: "caller", format: "raw", max_bytes: 64, after: 0 } },
    context(),
  );
  assert.deepEqual(
    {
      output: Buffer.from(result.output, "base64").toString("utf8"),
      from: result.from,
      next: result.next,
      replayFrom: result.replay_from,
      lost: result.history_lost,
      truncated: result.truncated_tail,
    },
    { output: "second", from: 5, next: 11, replayFrom: 5, lost: true, truncated: false },
  );
});

// @covers mcp-server: Current presentation snapshot reads
test("server terminal adapter serves current emulated text and ANSI snapshots", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority({
      maxScrollback: 32,
      checkpointIntervalBytes: 1_000_000,
      checkpointIntervalMs: 1_000_000,
    }),
    generateSessionId: () => "caller",
  });
  await terminal.createSession({ projectId: "project-a", sessionId: "caller", cols: 5, rows: 3 });
  pty.processes[0].emitData("\x1b[31mabcde\x1b[0mfghij\rX  ");
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver() }),
  });
  const request = (id, params) => dispatch(
    { id, version: 1, op: "read_terminal", params },
    { ...context(), requestId: id },
  );
  const text = await request("text", { terminal: "caller", format: "text", lines: 2, max_bytes: 128 });
  assert.equal(text.output, "abcde\nX  ij");
  assert.equal(text.output.includes("\x1b"), false);
  assert.deepEqual(text.dimensions, { cols: 5, rows: 3 });
  assert.equal(text.presentation_truncated, false);

  const ansi = await request("ansi", { terminal: "caller", format: "ansi", max_bytes: 128 });
  assert.match(ansi.output, /abcde/u);
  assert.ok(ansi.output.includes(`${String.fromCharCode(27)}[31m`));
  assert.equal(ansi.format, "ansi");
  assert.equal(ansi.output_position, text.output_position);
});

function presentationTerminal(sessionIds) {
  const pty = createPtyFactory();
  const ids = [...sessionIds];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority({
      maxScrollback: 32,
      checkpointIntervalBytes: 1_000_000,
      checkpointIntervalMs: 1_000_000,
    }),
    generateSessionId: () => ids.shift(),
  });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver() }),
  });
  let serial = 0;
  const request = (op, params) => {
    const id = `${op}-${++serial}`;
    return dispatch({ id, version: 1, op, params }, { ...context(), requestId: id });
  };
  return { pty, terminal, request };
}

// @covers mcp-server: Two distinct output representations
test("a raw read is a byte range of the PTY stream, not a range of rendered rows", async () => {
  const { pty, terminal, request } = presentationTerminal(["caller"]);
  await terminal.createSession({ projectId: "project-a", cols: 10, rows: 3 });
  // The second write moves the cursor up and erases the first row, so the
  // rendered rows no longer hold what the stream carried.
  const first = "old row\r\nkeep\r\n";
  const second = "\x1b[2A\x1b[2Knew";
  pty.processes[0].emitData(first);
  pty.processes[0].emitData(second);

  const raw = await request("read_terminal", { terminal: "caller", format: "raw", max_bytes: 256, after: 0 });
  assert.equal(Buffer.from(raw.output, "base64").toString("utf8"), first + second);
  assert.deepEqual({ from: raw.from, next: raw.next }, { from: 0, next: Buffer.byteLength(first + second) });
  for (const key of ["rows", "lines", "dimensions", "dropped_rows", "presentation_truncated"])
    assert.equal(key in raw, false, `raw response carries no ${key}`);

  const text = await request("read_terminal", { terminal: "caller", format: "text", max_bytes: 256 });
  assert.equal(text.output.includes("old row"), false, "the presentation shows the rewritten row");
  assert.match(text.output, /^new\nkeep/u);

  // Asking for a row count on a raw read, or a byte cursor on a presentation
  // read, is refused rather than mixing the two.
  assert.equal((await request("read_terminal", { terminal: "caller", format: "raw", lines: 2 })).error.code, "bad_request");
  assert.equal((await request("read_terminal", { terminal: "caller", format: "text", after: 0 })).error.code, "bad_request");
});

// @covers mcp-server: Canonical stream positions
test("replay_from and output_position are per-session byte positions that end with the session", async () => {
  const { pty, terminal, request } = presentationTerminal(["caller", "sibling"]);
  await terminal.createSession({ projectId: "project-a", cols: 10, rows: 3 });
  await terminal.createSession({ projectId: "project-a", cols: 10, rows: 3 });
  pty.processes[1].emitData("αβ\r\n");

  const status = await request("get_terminal_status", { terminal: "sibling" });
  assert.deepEqual({ replay: status.replay_from, output: status.output_position }, { replay: 0, output: 6 });
  const callerStatus = await request("get_terminal_status", { terminal: "caller" });
  assert.equal(callerStatus.output_position, 0, "each session has its own stream");
  const listed = await request("list_terminals", {});
  assert.equal(listed.terminals.find((row) => row.terminal === "sibling").output_position, 6);

  pty.processes[1].emitData("more");
  const page = await request("read_terminal", { terminal: "sibling", format: "raw", after: status.output_position, max_bytes: 64 });
  assert.equal(Buffer.from(page.output, "base64").toString("utf8"), "more");
  assert.equal(page.next, 10);

  pty.processes[1].emitExit({ exitCode: 0 });
  assert.equal(terminal.releaseSession("sibling"), true);
  for (const [op, params] of [
    ["read_terminal", { terminal: "sibling", format: "raw", after: page.next }],
    ["read_terminal", { terminal: "sibling", format: "raw", after: status.replay_from }],
    ["get_terminal_status", { terminal: "sibling" }],
  ]) {
    const result = await request(op, params);
    assert.equal(result.ok, false, op);
    assert.equal(result.error.code, "terminal_not_found", op);
  }
});

// @covers mcp-server: Presentation snapshots are not transcripts
test("successive presentation snapshots may repeat rows while raw ranges never do", async () => {
  const { pty, terminal, request } = presentationTerminal(["caller"]);
  await terminal.createSession({ projectId: "project-a", cols: 10, rows: 3 });
  pty.processes[0].emitData("alpha\r\nbeta\r\n");
  const firstSnapshot = await request("read_terminal", { terminal: "caller", format: "text", max_bytes: 256 });
  const firstRaw = await request("read_terminal", { terminal: "caller", format: "raw", after: 0, max_bytes: 256 });
  pty.processes[0].emitData("gamma\r\n");
  const secondSnapshot = await request("read_terminal", { terminal: "caller", format: "text", max_bytes: 256 });
  const secondRaw = await request("read_terminal", { terminal: "caller", format: "raw", after: firstRaw.next, max_bytes: 256 });

  assert.equal(secondSnapshot.ok, undefined, "a repeated row is not an error");
  assert.match(firstSnapshot.output, /alpha\nbeta/u);
  assert.match(secondSnapshot.output, /alpha\nbeta\ngamma/u, "the second snapshot repeats earlier rows");
  assert.equal(Buffer.from(secondRaw.output, "base64").toString("utf8"), "gamma\r\n", "the raw range continues without repeating");
  assert.equal(secondRaw.from, firstRaw.next);
});

// @covers mcp-server: Capability reporting
test("server terminal adapter reports adapter-global availability before optional waits", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => "caller",
  });
  await terminal.createSession({ projectId: "project-a", sessionId: "caller", cols: 8, rows: 3 });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver() }),
  });
  const capabilities = await dispatch(
    { id: "capabilities", version: 1, op: "get_mcp_capabilities", params: {} },
    context(),
  );
  const available = Object.fromEntries(capabilities.tools.map((entry) => [entry.tool, entry.available]));
  assert.equal(available.read_terminal, true);
  assert.equal(available.search_terminal, true);
  assert.equal(available.wait_for_idle, false);
  assert.equal(available.wait_for_command, false);
  assert.equal(available.wait_for_attention, false);
});

// @covers mcp-server: Presentation search results
test("server terminal adapter searches literal presentation rows with bounded ordered context (#1515)", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority({
      maxScrollback: 1_000,
      checkpointIntervalBytes: 1_000_000,
      checkpointIntervalMs: 1_000_000,
    }),
    generateSessionId: () => "caller",
  });
  await terminal.createSession({ projectId: "project-a", sessionId: "caller", cols: 80, rows: 4 });
  pty.processes[0].emitData("first\r\na.b\r\nlast\r\n");
  const batch = `${"é".repeat(76)}\r\n`.repeat(100);
  for (let index = 0; index < 6; index += 1) pty.processes[0].emitData(batch);
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, launchResolver: createLaunchResolver() }),
  });
  const result = await dispatch(
    {
      id: "search",
      version: 1,
      op: "search_terminal",
      params: {
        terminal: "caller",
        query: ".",
        case_sensitive: true,
        context_lines: 1,
        max_matches: 20,
        max_bytes: 512,
      },
    },
    context(),
  );
  assert.deepEqual(result.matches.map((match) => match.text), ["a.b"]);
  assert.deepEqual(result.matches[0].before, ["first"]);
  assert.deepEqual(result.matches[0].after, ["last"]);
  assert.equal(result.matches_truncated, false);
  assert.equal(result.presentation_truncated, false);
  assert.equal(Buffer.byteLength(JSON.stringify(result), "utf8") <= 512, true);
});

test("open_terminal resolves a canonical launch before spawn and reconciles its panel", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "opened"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
  });
  const caller = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  let persisted;
  const workspace = new WorkspaceRepository(
    {
      async load() {
        return persisted;
      },
      async commit(state) {
        persisted = state;
      },
    },
    "server-a",
  );
  const initial = await workspace.load();
  const viewId = initial.viewOrder[0];
  await workspace.apply({
    commandId: "project",
    command: {
      type: "project.create",
      projectId: "project-a",
      viewId,
      root: "/workspace",
      name: "Project",
    },
  });
  await workspace.apply({
    commandId: "caller-panel",
    command: {
      type: "terminal.createPanel",
      sessionId: caller.sessionId,
      projectId: "project-a",
      panelId: "panel-caller",
      title: "Caller",
      cwd: "/workspace",
      createdAt: 1,
    },
  });
  const launchResolver = createLaunchResolver({ cwd: "/canonical/worktree" });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({
      terminal,
      workspace,
      launchResolver,
    }),
  });

  const opened = await dispatch(
    {
      id: "open-canonical",
      version: 1,
      op: "open_terminal",
      params: { name: "Worker", cwd: "/requested" },
    },
    { ...context(), requestId: "open-canonical" },
  );

  assert.deepEqual(opened, {
    terminal: "opened",
    projectId: "project-a",
    status: "running",
  });
  assert.equal(launchResolver.intents.length, 1);
  assert.equal(launchResolver.intents[0].explicitCwd, "/requested");
  assert.equal(launchResolver.intents[0].activePanelId, "panel-caller");
  assert.deepEqual(pty.processes[1].options, {
    projectId: "project-a",
    // The factory is told which session it is spawning, so one that holds
    // PTYs outside the server process can name them by server identity.
    sessionId: "opened",
    shellPath: "/bin/test-shell",
    shell: "/bin/test-shell",
    args: ["--login"],
    cwd: "/canonical/worktree",
    env: { TERM: "xterm-256color" },
    cols: 80,
    rows: 24,
  });
  const state = await workspace.load();
  assert.equal(state.panels["p:opened"].title, "Worker");
  assert.equal(state.panels["p:opened"].cwd, "/canonical/worktree");
  assert.equal(state.terminalSessions.opened.projectId, "project-a");
});

test("open_terminal spawn failure leaves no terminal session or durable panel", async () => {
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: { spawn() { throw new Error("sensitive provider failure"); } },
    generateSessionId: () => "failed-open",
  });
  let persisted;
  const workspace = new WorkspaceRepository({
    async load() { return persisted; },
    async commit(state) { persisted = state; },
  }, "server-a");
  const initial = await workspace.load();
  await workspace.apply({ commandId: "project", command: { type: "project.create", projectId: "project-a", viewId: initial.viewOrder[0], root: "/workspace", name: "Project" } });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({ terminal, workspace, launchResolver: createLaunchResolver() }),
  });

  const result = await dispatch(
    { id: "failed-open", version: 1, op: "open_terminal", params: {} },
    { ...context(), requestId: "failed-open" },
  );

  assert.equal(result.ok, false);
  assert.equal(terminal.getSession("failed-open"), undefined);
  const state = await workspace.load();
  assert.equal(state.terminalSessions["failed-open"], undefined);
  assert.equal(state.panels["p:failed-open"], undefined);
  assert.doesNotMatch(JSON.stringify(result), /sensitive provider failure/u);
});

// @covers mcp-server: Terminal names over MCP
test("server terminal adapter renames through the workspace and never writes the server's split layout or active panel", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "sibling", "split"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
  });
  const caller = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  const sibling = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  let persisted;
  const workspace = new WorkspaceRepository(
    {
      async load() {
        return persisted;
      },
      async commit(state) {
        persisted = state;
      },
    },
    "server-a",
  );
  const initial = await workspace.load();
  const viewId = initial.viewOrder[0];
  await workspace.apply({
    commandId: "project",
    command: {
      type: "project.create",
      projectId: "project-a",
      viewId,
      root: "/workspace",
      name: "Project",
    },
  });
  await workspace.apply({
    commandId: "caller",
    command: {
      type: "terminal.create",
      sessionId: caller.sessionId,
      projectId: "project-a",
      createdAt: 1,
    },
  });
  await workspace.apply({
    commandId: "sibling",
    command: {
      type: "terminal.create",
      sessionId: sibling.sessionId,
      projectId: "project-a",
      createdAt: 2,
    },
  });
  await workspace.apply({
    commandId: "caller-panel",
    command: {
      type: "panel.create",
      panel: {
        id: "panel-caller",
        projectId: "project-a",
        type: "terminal",
        sessionId: caller.sessionId,
        createdAt: 1,
      },
    },
  });
  await workspace.apply({
    commandId: "sibling-panel",
    command: {
      type: "panel.create",
      panel: {
        id: "panel-sibling",
        projectId: "project-a",
        type: "terminal",
        sessionId: sibling.sessionId,
        createdAt: 2,
      },
    },
  });

  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
    workspace,
    renameTerminal: () => {
      throw new Error("renderer rename callback must not run");
    },
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const request = (id, op, params) => dispatch({ id, version: 1, op, params }, { ...context(), requestId: id });
  const before = await workspace.load();

  assert.deepEqual(
    await request("workspace-rename", "rename_terminal", {
      terminal: "sibling",
      name: "Worker",
    }),
    { terminal: "sibling", renamed: true, name: "Worker" },
  );
  const split = await request("workspace-split", "split_terminal", {
    terminal: "sibling",
    direction: "below",
  });
  assert.equal(split.terminal, "split");
  assert.equal(split.placed, false);
  const updated = await workspace.load();
  assert.equal(updated.panels["panel-sibling"].title, "Worker");
  // The new terminal is a workspace fact every device sees...
  assert.equal(updated.panels["p:split"].projectId, "project-a");
  assert.equal(updated.panels["p:split"].folderId, updated.panels["panel-sibling"].folderId);
  // ...but where it sits and what is in front are each device's own.
  assert.equal(before.projects["project-a"].layout.kind, "stack");
  assert.equal(updated.projects["project-a"].layout.kind, "stack");
  for (const folder of Object.values(updated.folders)) assert.equal(folder.layout.kind, "stack");

  // keep_tab: true ends the terminal and leaves its tab, for the user to review.
  assert.deepEqual(
    await request("workspace-close-keep", "close_terminal", { terminal: "split", keep_tab: true }),
    { terminal: "split", closed: true, tab_kept: true },
  );
  assert.ok((await workspace.load()).panels["p:split"]);
  // Closing it again without keep_tab cleans the kept tab up.
  assert.deepEqual(
    // A client may reuse its request ids; each close still applies.
    await request("workspace-close", "close_terminal", { terminal: "split" }),
    { terminal: "split", closed: true, tab_kept: false },
  );
  assert.equal((await workspace.load()).panels["p:split"], undefined);
  // By default the tab goes with the terminal.
  assert.deepEqual(
    await request("workspace-close", "close_terminal", { terminal: "sibling" }),
    { terminal: "sibling", closed: true, tab_kept: false },
  );
  const closed = await workspace.load();
  assert.equal(closed.panels["panel-sibling"], undefined);
  assert.ok(closed.panels["panel-caller"]);
});

// @covers mcp-server: Wait tool semantics
// @covers mcp-server: Bounded waits
// @covers terminal-activity-signals: Unknown activity presentation
test("server terminal adapter waits on canonical activity transitions with bounded timeout", async () => {
  const pty = createPtyFactory();
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => "caller",
  });
  const activity = new TerminalActivityService({ serverId: "server-a" });
  const handle = await terminal.createSession({
    projectId: "project-a",
    cols: 80,
    rows: 24,
  });
  const identity = {
    serverId: "server-a",
    projectId: "project-a",
    sessionId: handle.sessionId,
  };
  activity.register(identity);
  // Each wait's deadline is the test's to fire, and each signal is sent only
  // once the wait is listening, so neither can race the other.
  const deadlines = new Set();
  const waitTimers = {
    setTimeout(handler) {
      const deadline = { handler };
      deadlines.add(deadline);
      return deadline;
    },
    clearTimeout(deadline) {
      deadlines.delete(deadline);
    },
  };
  let listening;
  const subscribe = activity.subscribe.bind(activity);
  activity.subscribe = (listener) => {
    const unsubscribe = subscribe(listener);
    listening?.();
    return unsubscribe;
  };
  const once = () => new Promise((resolve) => { listening = resolve; });
  const dispatch = createTerminalControlAdapter({
    adapter: createServerTerminalControlAdapter({
      terminal,
      launchResolver: createLaunchResolver(),
      activity,
      maxWaitSeconds: 2,
      waitTimers,
    }),
  });
  const request = (id, op, params) => dispatch({ id, version: 1, op, params }, { ...context(), requestId: id });

  activity.ingestSignal(identity, { kind: "command", phase: "executing" });
  let subscribed = once();
  const idlePending = request("idle", "wait_for_idle", {
    terminal: "caller",
    seconds: 1,
    timeout: 1,
  });
  await subscribed;
  activity.ingestSignal(identity, {
    kind: "command",
    phase: "finished",
    exitCode: 7,
  });
  assert.deepEqual(await idlePending, {
    terminal: "caller",
    idle: true,
    timedOut: false,
    exitCode: 7,
  });

  subscribed = once();
  const commandPending = request("command", "wait_for_command", {
    terminal: "caller",
    timeout: 1,
  });
  await subscribed;
  activity.ingestSignal(identity, { kind: "command", phase: "executing" });
  activity.ingestSignal(identity, {
    kind: "command",
    phase: "finished",
    exitCode: 3,
  });
  assert.deepEqual(await commandPending, {
    terminal: "caller",
    completed: true,
    timedOut: false,
    exitCode: 3,
  });

  subscribed = once();
  const attentionPending = request("attention", "wait_for_attention", {
    terminal: "caller",
    timeout: 1,
  });
  await subscribed;
  activity.ingestSignal(identity, { kind: "bell" });
  assert.deepEqual(await attentionPending, {
    terminal: "caller",
    attention: true,
    timedOut: false,
    exitCode: 3,
  });

  // Unknown is reported as unknown, and is never the idleness a wait asks for.
  activity.ingestSignal(identity, { kind: "userInput" });
  activity.setObservationSettled(false);
  activity.ingestSignal(identity, { kind: "command", phase: "executing" });
  const unknown = await request("unknown", "get_terminal_status", { terminal: "caller" });
  assert.equal(unknown.activity.status, "unknown");
  assert.equal("uncertain" in unknown.activity, false);
  subscribed = once();
  let woke = false;
  const unknownWait = request("unknown-idle", "wait_for_idle", { terminal: "caller", seconds: 1, timeout: 1 })
    .then((result) => { woke = true; return result; });
  await subscribed;
  activity.setObservationSettled(true);
  activity.setObservationSettled(false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(woke, false);
  activity.ingestSignal(identity, { kind: "command", phase: "finished", exitCode: 3 });
  assert.equal((await unknownWait).idle, true);
  activity.setObservationSettled(true);

  activity.ingestSignal(identity, { kind: "userInput" });
  assert.deepEqual(
    await request("zero-idle", "wait_for_idle", {
      terminal: "caller",
      seconds: 0,
    }),
    { terminal: "caller", idle: true, timedOut: false, exitCode: 3 },
  );
  // Nothing arrives, and the deadline the wait armed is fired.
  subscribed = once();
  const timingOut = request("timeout", "wait_for_attention", {
    terminal: "caller",
    timeout: 0.01,
  });
  await subscribed;
  assert.equal(deadlines.size, 1, "the wait armed exactly one deadline");
  for (const deadline of [...deadlines]) deadline.handler();
  assert.deepEqual(await timingOut, {
    terminal: "caller",
    attention: false,
    timedOut: true,
  });
});

// @covers mcp-server: Project-implicit tool surface
// @covers mcp-server: run_command response contract
test("run_command frames with bracketed paste only when the program enabled it", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "shell"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
  });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const run = (id, command) =>
    dispatch({ id, version: 1, op: "run_command", params: { terminal: "shell", command } }, { ...context(), requestId: id });
  const shell = pty.processes[1];

  const decoded = () => shell.writes.map((bytes) => new TextDecoder().decode(bytes));
  const plain = await run("plain", "X=1 sh -c 'echo $X'\necho two");
  assert.equal(plain.bracketed, false);
  assert.deepEqual(decoded().slice(0, 2), ["X=1 sh -c 'echo $X'\recho two", "\r"]);

  shell.emitData("\u001b[?2004h$ ");
  const framed = await run("framed", "echo one\necho two");
  assert.equal(framed.bracketed, true);
  assert.equal(framed.from, 10);
  // The paste and its Enter are separate writes: an agent such as Claude Code
  // treats a carriage return in the same read as the paste as pasted text.
  assert.deepEqual(decoded().slice(2), ["\u001b[200~echo one\necho two\u001b[201~", "\r"]);
  assert.equal(framed.submitted_bytes, Buffer.byteLength("\u001b[200~echo one\necho two\u001b[201~\r", "utf8"));
  await terminal.stop?.();
});

test("write_terminal presses named keys and Enter as separate writes after the text", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "agent"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
    maxInputBytes: 24,
  });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  const pauses = [];
  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
    inputDelay: async (ms) => {
      pauses.push(ms);
    },
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const write = (id, params) =>
    dispatch({ id, version: 1, op: "write_terminal", params: { terminal: "agent", ...params } }, { ...context(), requestId: id });
  const agent = pty.processes[1];
  const decoded = () => agent.writes.map((bytes) => new TextDecoder().decode(bytes));

  const sent = await write("send", { text: "merge it", keys: ["Backspace", "Ctrl+C"], submit: true });
  assert.deepEqual(decoded(), ["merge it", "\u007f", "\u0003", "\r"]);
  assert.equal(sent.bytes, Buffer.byteLength("merge it\u007f\u0003\r"));
  assert.equal(sent.submitted, true);
  assert.equal(pauses.length, 3);
  assert.ok(pauses.every((ms) => ms > 0));

  agent.emitData("\u001b[?2004h");

  // Enter alone, for text already in an agent's input.
  pauses.length = 0;
  assert.equal((await write("enter", { submit: true })).bytes, 1);
  assert.deepEqual(decoded().slice(4), ["\r"]);
  assert.equal(pauses.length, 0);

  const empty = await write("empty", { text: "" });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, "bad_request");
  assert.match(empty.error.message, /keys/);
  const unknown = await write("unknown", { text: "x", keys: ["Ctrl+Q"] });
  assert.equal(unknown.ok, false);
  assert.match(unknown.error.message, /Backspace/);
  const tooMany = await write("too-many", { text: "x", keys: Array.from({ length: 65 }, () => "Left") });
  assert.equal(tooMany.ok, false);
  assert.equal(tooMany.error.code, "bad_request");
  assert.equal(agent.writes.length, 5);

  // Text, keys, and Enter, in order, each on its own, with exact byte counts.
  const ordered = await write("ordered", { text: "ab", keys: ["Backspace", "Left"], submit: true });
  assert.deepEqual(decoded().slice(5), ["\u001b[200~ab\u001b[201~", "\u007f", "\u001b[D", "\r"]);
  assert.deepEqual([ordered.bytes, ordered.submitted], [19, true]);

  // Enter as a key is not a submit.
  const enterKey = await write("enter-key", { keys: ["Enter"] });
  assert.deepEqual(decoded().slice(9), ["\r"]);
  assert.deepEqual([enterKey.bytes, enterKey.submitted], [1, false]);
  // With no submit flag, text and explicit Enter still use raw input.
  await write("raw-enter", { text: "ab", keys: ["Enter"] });
  assert.deepEqual(decoded().slice(10), ["ab", "\r"]);

  const literal = "a\tb\r\nc\n";
  await write("literal", { text: literal, submit: true });
  assert.deepEqual(decoded().slice(12), [`\u001b[200~${literal}\u001b[201~`, "\r"]);

  for (const text of ["\u001b[201~text", "\u009b201~text", "one\rtwo", "a\u0003b", "a\u007fb"]) {
    const from = agent.writes.length;
    assert.equal((await write("raw-control", { text, submit: true })).submitted, true);
    assert.deepEqual(decoded().slice(from), [text, "\r"]);
  }

  const exact = "é".repeat(6);
  const boundaryStart = agent.writes.length;
  assert.equal((await write("exact-limit", { text: exact, submit: true })).bytes, 25);
  assert.deepEqual(decoded().slice(boundaryStart), [`\u001b[200~${exact}\u001b[201~`, "\r"]);
  const raw = `${exact}é`;
  assert.equal((await write("frame-over-limit", { text: raw, submit: true })).bytes, 15);
  assert.deepEqual(decoded().slice(boundaryStart + 2), [raw, "\r"]);
  assert.equal((await write("raw-over-limit", { text: "é".repeat(13), submit: true })).ok, false);
  assert.equal(agent.writes.length, boundaryStart + 4);

  agent.emitData("\u001b[?2004l");
  await write("disabled", { text: "x", submit: true });
  assert.deepEqual(decoded().slice(boundaryStart + 4), ["x", "\r"]);
  await terminal.shutdown();
});

test("a write_terminal call cancelled between its text and Enter writes no Enter", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "agent"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
    presentationCheckpoints: new TerminalPresentationCheckpointAuthority(),
  });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  await terminal.createSession({ projectId: "project-a", cols: 80, rows: 24 });
  pty.processes[1].emitData("\u001b[?2004h");
  const controller = new AbortController();
  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
    inputDelay: async () => {
      controller.abort();
    },
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const result = await dispatch(
    { id: "cancel", version: 1, op: "write_terminal", params: { terminal: "agent", text: "merge it", keys: ["Left"], submit: true } },
    { ...context(), requestId: "cancel", signal: controller.signal },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "cancelled");
  assert.deepEqual(pty.processes[1].writes.map((bytes) => new TextDecoder().decode(bytes)), ["\u001b[200~merge it\u001b[201~"]);
  await terminal.shutdown();
});

// @covers mcp-server: Closing a terminal
test("close_terminal's edge cases: no tab, out of scope, a failed end, and a tab the workspace will not remove", async () => {
  const pty = createPtyFactory();
  const ids = ["caller", "bare", "worker", "stuck", "pinned", "raced"];
  const terminal = new TerminalService({
    serverId: "server-a",
    ptyFactory: pty,
    generateSessionId: () => ids.shift(),
  });
  const open = (projectId) => terminal.createSession({ projectId, cols: 80, rows: 24 });
  await open("project-a");
  await open("project-a"); // "bare": a terminal with no tab
  await open("project-b"); // "worker": outside the caller's project
  const stuck = await open("project-a");
  await open("project-a"); // "pinned": its tab cannot be removed
  await open("project-a"); // "raced": a client closes its tab meanwhile
  let persisted;
  let refuseClose = false;
  const workspace = new WorkspaceRepository(
    {
      async load() {
        return persisted;
      },
      async commit(state) {
        if (refuseClose && Object.keys(persisted?.panels ?? {}).length > Object.keys(state.panels).length)
          throw new Error("disk full");
        persisted = state;
      },
    },
    "server-a",
  );
  const viewId = (await workspace.load()).viewOrder[0];
  let n = 0;
  const apply = (command) => workspace.apply({ commandId: `setup-${++n}`, command });
  for (const projectId of ["project-a", "project-b"])
    await apply({ type: "project.create", projectId, viewId, root: `/${projectId}`, name: projectId });
  for (const [sessionId, projectId] of [["caller", "project-a"], ["bare", "project-a"], ["worker", "project-b"], ["stuck", "project-a"], ["pinned", "project-a"], ["raced", "project-a"]])
    await apply({ type: "terminal.create", sessionId, projectId, createdAt: n });
  for (const [sessionId, projectId] of [["worker", "project-b"], ["stuck", "project-a"], ["pinned", "project-a"], ["raced", "project-a"]])
    await apply({
      type: "panel.create",
      panel: { id: `panel-${sessionId}`, projectId, type: "terminal", sessionId, createdAt: n },
    });

  const adapter = createServerTerminalControlAdapter({
    terminal,
    launchResolver: createLaunchResolver(),
    workspace,
  });
  const dispatch = createTerminalControlAdapter({ adapter });
  const request = (id, params) =>
    dispatch({ id, version: 1, op: "close_terminal", params }, { ...context(), requestId: id });

  // A terminal with no tab is ended, and no tab is kept, whatever was asked.
  assert.deepEqual(await request("bare", { terminal: "bare", keep_tab: true }), {
    terminal: "bare",
    closed: true,
    tab_kept: false,
  });

  // A terminal outside the caller's scope: nothing ends and nothing closes.
  assert.equal((await request("worker", { terminal: "worker" })).error.code, "terminal_not_found");
  assert.equal(terminal.getSession("worker").status, "running");
  assert.ok((await workspace.load()).panels["panel-worker"]);

  // A session that cannot be ended keeps its tab, and the call fails.
  const stuckProcess = pty.processes[3];
  stuckProcess.kill = () => {
    throw new Error("kill refused");
  };
  assert.equal((await request("stuck", { terminal: "stuck" })).ok, false);
  assert.ok((await workspace.load()).panels["panel-stuck"]);
  assert.equal(stuck.sessionId, "stuck");

  // A client closes the tab while the session is being ended: still a success.
  pty.processes[5].kill = async () => {
    await apply({ type: "panel.close", panelId: "panel-raced" });
  };
  assert.deepEqual(await request("raced", { terminal: "raced" }), {
    terminal: "raced",
    closed: true,
    tab_kept: false,
  });

  // The session ends but the workspace will not remove the tab: the call
  // says so.
  refuseClose = true;
  const pinned = await request("pinned", { terminal: "pinned" });
  assert.equal(pinned.error.code, "internal");
  assert.match(pinned.error.message, /ended, but its tab could not be removed/);
  assert.ok((await workspace.load()).panels["panel-pinned"]);
});

// @covers mcp-server: Bounded waits
test("a wait bound above the shared maximum is rejected before the adapter waits", async () => {
  const { CONTROL_MAX_WAIT_SECONDS } = await import("../dist/index.js")
  let waited = 0
  const wait = () => { waited += 1; return { idle: true } }
  const dispatch = createTerminalControlAdapter({ adapter: { waitForIdle: wait, waitForCommand: wait, waitForAttention: wait } })
  const request = (op, params) => dispatch({ id: op, version: 1, op, params }, { ...context(), requestId: op })
  const over = CONTROL_MAX_WAIT_SECONDS + 1
  for (const [op, params] of [
    ["wait_for_idle", { terminal: "caller", seconds: 1, timeout: over }],
    ["wait_for_idle", { terminal: "caller", seconds: over }],
    ["wait_for_command", { terminal: "caller", timeout: over }],
    ["wait_for_attention", { terminal: "caller", timeout: over }],
  ]) {
    const result = await request(op, params)
    assert.equal(result.ok, false, `${op} ${JSON.stringify(params)}`)
    assert.equal(result.error.code, "bad_request")
  }
  assert.equal(waited, 0)
  // The maximum itself is accepted.
  const atMax = await request("wait_for_attention", { terminal: "caller", timeout: CONTROL_MAX_WAIT_SECONDS })
  assert.deepEqual(atMax, { idle: true })
})
