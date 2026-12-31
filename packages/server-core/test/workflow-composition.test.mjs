import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { TerminayClient } from "@terminay/client-core";
import { createInMemoryTransportPair } from "@terminay/protocol-conformance";
import { FEATURE_CAPABILITIES } from "@terminay/protocol";
import {
  createMemoryWorkflowTemplateBackend,
  createServerCoreComposition,
  WORKFLOW_EVENTS,
  WORKFLOW_LAUNCH_INSTRUCTION,
  WORKFLOW_OPERATIONS,
  WORKFLOW_RESUME_INSTRUCTION,
  WorkflowTemplateRepository,
} from "../dist/index.js";

const SERVER = "workflow-server";
const identity = { serverId: SERVER, projectId: "project-a", sessionId: "session-a" };
const target = { ...identity };

function recordingPty() {
  const processes = [];
  return {
    processes,
    spawn() {
      const data = new Set();
      const exits = new Set();
      const process = {
        pid: 6000 + processes.length,
        writes: [],
        write(bytes) { process.writes.push(typeof bytes === "string" ? bytes : new TextDecoder().decode(bytes)); },
        resize() {},
        kill() {},
        onData(listener) { data.add(listener); return () => data.delete(listener); },
        onExit(listener) { exits.add(listener); return () => exits.delete(listener); },
        emitData(value) { for (const listener of data) listener(new TextEncoder().encode(value)); },
        emitExit() { for (const listener of exits) listener({ exitCode: 0, signal: null }); },
      };
      processes.push(process);
      return process;
    },
  };
}

const template = {
  id: "tpl-standard",
  name: "Standard flow",
  description: "",
  category: "Shipping",
  openingPrompt: "Ship the feature.",
  steps: [
    { title: "Propose", prompt: "Write the proposal." },
    { title: "Apply", prompt: "Implement it.", icon: "wrench" },
  ],
};

async function composed({ directory, templateRead } = {}) {
  const templates = new WorkflowTemplateRepository(createMemoryWorkflowTemplateBackend());
  await templates.apply({ command: { type: "upsert", template } });
  if (templateRead !== undefined) {
    // Holds every template read until the test lets it go.
    const read = templates.template.bind(templates);
    templates.template = async (id) => { await templateRead; return read(id); };
  }
  const pty = recordingPty();
  const composition = createServerCoreComposition({
    allowUnresolvedTestSessions: true,
    serverId: SERVER,
    serverVersion: "test",
    capabilities: [],
    ptyFactory: pty,
    authenticate: ({ hello }) => ({
      clientId: hello.clientId,
      authScope: hello.clientId === "reader" ? "read" : "write",
      ...(hello.clientId.startsWith("bound-") ? { claims: { projectId: "project-b" } } : {}),
    }),
    workflows: { templates, ...(directory === undefined ? {} : { directory }) },
  });
  const cleanups = [];
  const connect = async (clientId) => {
    const pair = createInMemoryTransportPair({ autoOpen: false });
    await pair.open();
    const connection = composition.core.accept(pair.server);
    const task = connection.start();
    const client = new TerminayClient({ transport: pair.client, clientId, capabilities: [FEATURE_CAPABILITIES.workflows] });
    const hello = await client.connect();
    cleanups.push(async () => {
      await client.close().catch(() => undefined);
      await connection.close().catch(() => undefined);
      await task.catch(() => undefined);
    });
    // The operations' results, unwrapped from their envelopes.
    const api = {
      command: async (...args) => (await client.command(...args)).result,
      query: async (...args) => (await client.query(...args)).result,
      subscribe: (...args) => client.subscribe(...args),
    };
    return { client: api, hello };
  };
  await composition.start();
  await composition.terminal.createSession({ projectId: identity.projectId, sessionId: identity.sessionId, cols: 80, rows: 24 });
  return {
    composition,
    connect,
    process: () => pty.processes[0],
    close: async () => { for (const cleanup of cleanups) await cleanup(); await composition.shutdown(); },
  };
}

async function rejectsWith(promise, code, check = () => undefined) {
  await assert.rejects(promise, (error) => { assert.equal(error.code, code); check(error); return true; });
}

const launchText = `/goal ${template.openingPrompt} ${WORKFLOW_LAUNCH_INSTRUCTION}`;
const resumeText = `/goal ${template.openingPrompt} ${WORKFLOW_RESUME_INSTRUCTION}`;

/**
 * The texts the writes submit, one per Enter, after checking every write was
 * typed: no paste marker, no chunk over 128 characters or holding a line
 * break, and each Enter a write of its own.
 */
function typedSubmissions(writes) {
  const submitted = [];
  let text = "";
  for (const data of writes) {
    if (data === "\r") {
      submitted.push(text);
      text = "";
      continue;
    }
    assert.ok(!data.includes("\u001b[200~") && !data.includes("\u001b[201~"), "never a bracketed paste");
    assert.ok(data.length <= 128, `a chunk of ${data.length} characters`);
    assert.ok(!/[\r\n\t]/.test(data), "no line break, carriage return or tab inside the text");
    text += data;
  }
  assert.equal(text, "", "every text is submitted");
  return submitted;
}

test("the server advertises workflows only when they are composed", async () => {
  const server = await composed();
  try {
    const { hello } = await server.connect("desktop");
    assert.ok(hello.capabilities.includes(FEATURE_CAPABILITIES.workflows));
  } finally {
    await server.close();
  }
});

test("a launch attaches the template's steps, not started, and types the text in chunks, never pasted, submitted once", async () => {
  const server = await composed();
  const admitted = [];
  const write = server.composition.terminalInputSources.write.bind(server.composition.terminalInputSources);
  server.composition.terminalInputSources.write = (request) => { admitted.push(request); return write(request); };
  try {
    const { client } = await server.connect("desktop");
    server.process().emitData("\u001b[?2004h$ ");
    const view = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    assert.equal(view.state, "attached");
    assert.deepEqual(view.workflow.steps.map((step) => [step.title, step.status, step.icon]), [["Propose", "not_started", ""], ["Apply", "not_started", "wrench"]]);
    assert.equal(view.workflow.templateId, template.id);
    // The program enabled bracketed paste, and still nothing is pasted.
    assert.deepEqual(typedSubmissions(server.process().writes), [launchText]);
    assert.ok(server.process().writes.length > 2, "a long text is typed in several chunks");
    assert.equal(admitted.length, server.process().writes.length);
    assert.ok(admitted.every((request) => request.source === "workflow"));
  } finally {
    await server.close();
  }
});

test("without bracketed paste the launch text is still submitted once", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    // The same one line, typed, then Enter on its own.
    assert.deepEqual(typedSubmissions(server.process().writes), [launchText]);
  } finally {
    await server.close();
  }
});

// @covers terminal-workflows: Launching adds a workflow
// @covers terminal-workflows: Launch text
test("a second launch adds a workflow and its text says which one; naming one replaces it", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const launch = (extra = {}) => client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target, ...extra });
    const first = await launch();
    const second = await launch();
    assert.notEqual(second.workflow.id, first.workflow.id);
    const open = async () => (await client.query(WORKFLOW_OPERATIONS.owned, { terminalSessionId: identity.sessionId })).workflows.map((view) => view.id);
    assert.deepEqual(await open(), [first.workflow.id, second.workflow.id]);
    const typed = typedSubmissions(server.process().writes);
    assert.equal(typed[0], launchText);
    assert.ok(typed[1].includes(second.workflow.id) && typed[1].startsWith(launchText));
    // Resuming needs to know which, and says which.
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.resume, { target }), "validation");
    await client.command(WORKFLOW_OPERATIONS.resume, { target, workflowId: first.workflow.id });
    assert.ok(typedSubmissions(server.process().writes)[2].includes(first.workflow.id));
    await assert.rejects(launch({ replaceWorkflowId: "wf-stale" }));
    const third = await launch({ replaceWorkflowId: first.workflow.id });
    assert.deepEqual(await open(), [second.workflow.id, third.workflow.id]);
    assert.equal(typedSubmissions(server.process().writes).length, 4, "a refusal types nothing");
  } finally {
    await server.close();
  }
});

// @covers workflow-owners: Workflows are one list with owners
// @covers workflow-owners: Who sees a workflow
test("a bot's and a closed terminal's workflow reach only clients that may see them", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const bound = (await server.connect("bound-phone")).client;
    const store = server.composition.workflowStore;
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    const bot = store.create({ kind: "bot", botId: "bot1" }, { ...launched.workflow, id: "wf-bot" });
    const list = async (who, payload = { owners: true }) => (await who.query(WORKFLOW_OPERATIONS.list, payload)).workflows;
    assert.deepEqual((await list(client)).map((view) => view.id).sort(), [launched.workflow.id, bot.id].sort());
    const listed = (await list(client)).find((view) => view.id === bot.id);
    assert.deepEqual(listed.owner, { kind: "bot", botId: "bot1" });
    assert.ok(listed.workflow.steps.every((step) => step.prompt === ""), "a list carries no prompts of the bots'");
    // A client from before owners reads one per terminal.
    assert.deepEqual((await list(client, {})).map((view) => view.id), [launched.workflow.id]);
    assert.equal((await client.query(WORKFLOW_OPERATIONS.get, { workflowId: bot.id })).workflow.steps[0].prompt, "Write the proposal.");
    for (const workflowId of [bot.id, launched.workflow.id, "wf-none"]) {
      await rejectsWith(bound.query(WORKFLOW_OPERATIONS.get, { workflowId }), "not_found");
      await rejectsWith(bound.command(WORKFLOW_OPERATIONS.remove, { workflowId }), "not_found");
    }
    assert.deepEqual(await list(bound), []);
    await assert.rejects(bound.query(WORKFLOW_OPERATIONS.owned, { botId: "bot1" }));
    // Closing the terminal ends its workflow, which stays readable here only.
    server.process().emitExit();
    while (store.get(launched.workflow.id).endedAt === null) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal((await client.query(WORKFLOW_OPERATIONS.get, { workflowId: launched.workflow.id })).workflow.id, launched.workflow.id);
    await rejectsWith(bound.query(WORKFLOW_OPERATIONS.get, { workflowId: launched.workflow.id }), "not_found");
    assert.deepEqual(await list(client, {}), []);
    await client.command(WORKFLOW_OPERATIONS.remove, { workflowId: bot.id });
    assert.equal(store.get(bot.id), undefined);
  } finally {
    await server.close();
  }
});

// @covers bot-workflows: A bot's Workflows page
test("a bot's workflows are read in pages, unfinished first and newest first", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const store = server.composition.workflowStore;
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    const owner = { kind: "bot", botId: "bot1" };
    const add = (id, status) => store.create(owner, { ...launched.workflow, id, steps: launched.workflow.steps.map((step) => ({ ...step, status })) });
    for (let n = 1; n <= 49; n += 1) add(`done-${n}`, "done");
    add("open-1", "not_started");
    add("open-2", "not_started");
    const first = await client.query(WORKFLOW_OPERATIONS.owned, { botId: "bot1" });
    assert.equal(first.unfinished, 2);
    assert.deepEqual(first.workflows.slice(0, 3).map((view) => view.id), ["open-2", "open-1", "done-49"]);
    assert.equal(first.workflows.length, 50);
    const rest = await client.query(WORKFLOW_OPERATIONS.owned, { botId: "bot1", offset: first.next });
    assert.deepEqual([rest.workflows.map((view) => view.id), rest.next], [["done-1"], undefined]);
  } finally {
    await server.close();
  }
});

// @covers terminal-workflows: Resuming a workflow
// @covers terminal-workflows: Terminay never runs a workflow step
test("resume types the resume text and changes no step", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    const stepId = launched.workflow.steps[0].id;
    await client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId, status: "running" });
    const before = await client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId });
    const resumed = await client.command(WORKFLOW_OPERATIONS.resume, { target });
    assert.deepEqual(resumed.workflow.steps, before.workflow.steps);
    assert.equal(resumed.resumeStepId, stepId);
    // Launch and resume each type their text, then Enter on its own.
    assert.deepEqual(typedSubmissions(server.process().writes), [launchText, resumeText]);
  } finally {
    await server.close();
  }
});

test("a terminal outside the caller's boundary, or a project it is not in, is refused as not found", async () => {
  const server = await composed();
  try {
    const bound = await server.connect("bound-phone");
    await rejectsWith(bound.client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target }), "not_found");
    const { client } = await server.connect("desktop");
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target: { ...target, projectId: "project-b" } }), "not_found");
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target: { ...target, serverId: "other" } }), "not_found");
    const reader = await server.connect("reader");
    await rejectsWith(reader.client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target }), "forbidden");
    assert.equal(server.process().writes.length, 0);
  } finally {
    await server.close();
  }
});

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("a workflow is changed and deleted by its id alone, inside the caller's boundary only", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const bound = await server.connect("bound-phone");
    const steps = [{ title: "One" }];
    const { id: workflowId } = await client.command(WORKFLOW_OPERATIONS.create, { target, workflow: { name: "Flow", steps } });
    server.process().emitExit({ exitCode: 0, signal: null });
    while (server.composition.workflowStore.get(workflowId).endedAt === null) await new Promise((resolve) => setTimeout(resolve, 5));
    const step = server.composition.workflowStore.get(workflowId).workflow.steps[0].id;
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: step, status: "done" }), "not_found");
    for (const [operation, payload] of [
      [WORKFLOW_OPERATIONS.update, { title: "Taken" }],
      [WORKFLOW_OPERATIONS.setTitle, { title: "Taken" }],
      [WORKFLOW_OPERATIONS.updateStep, { stepId: step, status: "done" }],
      [WORKFLOW_OPERATIONS.remove, {}],
    ])
      await rejectsWith(bound.client.command(operation, { workflowId, ...payload }), "not_found");
    assert.deepEqual((await bound.client.query(WORKFLOW_OPERATIONS.list, { all: true })).workflows, []);
    assert.equal((await client.command(WORKFLOW_OPERATIONS.updateStep, { workflowId, stepId: step, status: "done" })).workflow.steps[0].status, "done");
    assert.equal((await client.command(WORKFLOW_OPERATIONS.setTitle, { workflowId, title: "#1428" })).workflow.title, "#1428");
    assert.deepEqual((await client.query(WORKFLOW_OPERATIONS.list, { all: true })).workflows.map((view) => view.id), [workflowId]);
    await client.command(WORKFLOW_OPERATIONS.remove, { workflowId });
    assert.deepEqual((await client.query(WORKFLOW_OPERATIONS.list, { all: true })).workflows, []);
  } finally {
    await server.close();
  }
});

test("a change reaches a client that can see the terminal and no workflow reaches one that cannot", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const other = await server.connect("phone");
    const bound = await server.connect("bound-phone");
    const seen = [];
    const subscription = await other.client.subscribe(WORKFLOW_EVENTS.changed);
    subscription.onEvent((entry) => seen.push(entry.payload));
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    await client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: launched.workflow.steps[0].id, status: "done", note: "ok" });
    while (seen.length < 2) await new Promise((resolve) => setTimeout(resolve, 5));
    // Events carry the session and its state, never the workflow.
    assert.deepEqual(seen[0], { workflowId: launched.workflow.id, sessionId: identity.sessionId, state: "attached" });
    const fetched = await other.client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId });
    assert.equal(fetched.workflow.steps[0].note, "ok");
    assert.deepEqual((await bound.client.query(WORKFLOW_OPERATIONS.list, {})).workflows, []);
    await rejectsWith(bound.client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId }), "not_found");
    // A fresh client receives the workflow from the list.
    const late = await server.connect("laptop");
    const listed = await late.client.query(WORKFLOW_OPERATIONS.list, {});
    assert.equal(listed.workflows[0].workflow.id, launched.workflow.id);
  } finally {
    await server.close();
  }
});

test("a terminal that moves to another project while its launch reads the template is refused, and nothing changes", async () => {
  let release;
  const templateRead = new Promise((resolve) => { release = resolve; });
  const server = await composed({ templateRead });
  try {
    const { client } = await server.connect("desktop");
    const launch = client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    await new Promise((resolve) => setTimeout(resolve, 10));
    server.composition.terminal.rehomeSession(identity.sessionId, "project-b");
    release();
    await rejectsWith(launch, "not_found");
    assert.equal((await client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId })).state, "none");
    assert.deepEqual(server.process().writes, []);
  } finally {
    await server.close();
  }
});

// @covers terminal-workflows: A terminal's workflow is open while its session is
test("a workflow stays on a project move, ends with its terminal, and the user can remove it", async () => {
  const directory = mkdtempSync(join(tmpdir(), "terminay-workflow-composition-"));
  const server = await composed({ directory });
  try {
    const { client } = await server.connect("desktop");
    await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    server.composition.terminal.rehomeSession(identity.sessionId, "project-b");
    const moved = { ...target, projectId: "project-b" };
    assert.equal((await client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId })).state, "attached");
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.remove, { target }), "not_found");
    await client.command(WORKFLOW_OPERATIONS.remove, { target: moved });
    assert.equal((await client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId })).state, "none");
    await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target: moved });
    const store = server.composition.workflowStore;
    const owner = { kind: "terminal", sessionId: identity.sessionId };
    const [{ id }] = store.openOf(owner);
    server.process().emitExit();
    while (store.openOf(owner).length > 0) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(store.get(id).projectId, "project-b");
    assert.notEqual(store.get(id).endedAt, null);
  } finally {
    await server.close();
  }
});

// @covers terminal-workflows: Server-owned revisioned template state
test("template commands are revisioned and announce only the revision", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const seen = [];
    const subscription = await client.subscribe(WORKFLOW_EVENTS.templatesChanged);
    subscription.onEvent((entry) => seen.push(entry.payload));
    const state = await client.query(WORKFLOW_OPERATIONS.templatesGet, {});
    assert.deepEqual(state.categories, ["Shipping"]);
    const next = await client.command(
      WORKFLOW_OPERATIONS.templatesUpsert,
      { template: { ...template, id: "tpl-two", name: "Two" } },
      { expectedRevision: state.revision },
    );
    assert.deepEqual(next.templates.map((item) => item.id), ["tpl-standard", "tpl-two"]);
    await rejectsWith(
      client.command(WORKFLOW_OPERATIONS.templatesRemove, { templateId: "tpl-two" }, { expectedRevision: state.revision }),
      "conflict",
    );
    while (seen.length < 1) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.deepEqual(Object.keys(seen[0]).sort(), ["cursor", "revision"]);
  } finally {
    await server.close();
  }
});

// @covers server-runtime-and-protocol: Connection-scoped concurrent command idempotency
// @covers terminal-workflows: Server-owned revisioned template state
test("workflow template saves can reuse a command ID across connections", async () => {
  const server = await composed();
  try {
    const { client: first } = await server.connect("desktop");
    const { client: second } = await server.connect("phone");
    const save = (client, id, expectedRevision) => client.command(
      WORKFLOW_OPERATIONS.templatesUpsert,
      { template: { ...template, id, name: id } },
      { commandId: "save-1", expectedRevision },
    );

    assert.equal((await save(first, "tpl-a", 1)).revision, 2);
    const saved = await save(second, "tpl-b", 2);
    assert.equal(saved.revision, 3);
    assert.deepEqual(saved.templates.map((item) => item.id), ["tpl-standard", "tpl-a", "tpl-b"]);
    assert.deepEqual(await second.query(WORKFLOW_OPERATIONS.templatesGet, {}), saved);

    // A new connection from the same client still checks the supplied revision.
    const { client: reconnected } = await server.connect("phone");
    await rejectsWith(save(reconnected, "tpl-stale", 2), "conflict", (error) => {
      assert.equal(error.details.currentRevision, 3);
    });
    assert.deepEqual(await reconnected.query(WORKFLOW_OPERATIONS.templatesGet, {}), saved);
  } finally {
    await server.close();
  }
});

for (const length of [127, 128]) {
  // @covers server-runtime-and-protocol: Connection-scoped concurrent command idempotency
  test(`generated command IDs stay unique with a ${length}-character client ID`, async () => {
    const server = await composed();
    try {
      const clientId = "c".repeat(length);
      const { client, hello } = await server.connect(clientId);
      assert.equal(hello.clientId, clientId);
      const save = (id, expectedRevision) => client.command(
        WORKFLOW_OPERATIONS.templatesUpsert,
        { template: { ...template, id, name: id } },
        { expectedRevision },
      );

      assert.equal((await save("tpl-1", 1)).revision, 2);
      const saved = await save("tpl-2", 2);
      assert.equal(saved.revision, 3);
      assert.deepEqual(saved.templates.map((item) => item.id), ["tpl-standard", "tpl-1", "tpl-2"]);
      assert.deepEqual(await client.query(WORKFLOW_OPERATIONS.templatesGet, {}), saved);
    } finally {
      await server.close();
    }
  });
}

test("a workflow template retry with the same command ID applies once on its connection", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const options = { commandId: "save-1", expectedRevision: 1 };
    const payload = { template: { ...template, id: "tpl-a", name: "A" } };
    const saved = await client.command(WORKFLOW_OPERATIONS.templatesUpsert, payload, options);
    const replay = await client.command(WORKFLOW_OPERATIONS.templatesUpsert, payload, options);
    assert.equal(saved.revision, 2);
    assert.deepEqual(replay, saved);
    await rejectsWith(
      client.command(WORKFLOW_OPERATIONS.templatesUpsert, { template }, options),
      "conflict",
    );
    assert.deepEqual(await client.query(WORKFLOW_OPERATIONS.templatesGet, {}), saved);
  } finally {
    await server.close();
  }
});

// skip-workflow-steps

// @covers terminal-workflows: Panel step actions use the server's step update
test("a client skips and restores a step through update-step, and a stale expected status is refused", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    const [first, second] = launched.workflow.steps.map((step) => step.id);
    const skipped = await client.command(WORKFLOW_OPERATIONS.updateStep, {
      target, stepId: second, status: "skipped", note: "Skipped from the panel", expectedStatus: "not_started",
    });
    assert.equal(skipped.workflow.steps[1].status, "skipped");
    assert.equal(skipped.workflow.steps[1].note, "Skipped from the panel");
    await client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: first, status: "running" });
    await rejectsWith(
      client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: first, status: "skipped", expectedStatus: "not_started" }),
      "conflict",
      (error) => assert.equal(error.details.reason, "step_changed"),
    );
    await rejectsWith(
      client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: first, status: "skipped", expectedStatus: "bogus" }),
      "validation",
    );
    const restored = await client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId: second, status: "not_started", expectedStatus: "skipped" });
    assert.deepEqual([restored.workflow.steps[1].status, restored.workflow.steps[1].note], ["not_started", ""]);
    assert.equal(restored.workflow.steps[0].status, "running");
    // Nothing is typed by a step update: only the launch's text and Enter.
    assert.deepEqual(typedSubmissions(server.process().writes), [launchText]);
  } finally {
    await server.close();
  }
});

test("a step update naming a terminal outside the caller's reach, or another server, changes nothing", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("desktop");
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { templateId: template.id, target });
    const stepId = launched.workflow.steps[0].id;
    const bound = await server.connect("bound-phone");
    await rejectsWith(bound.client.command(WORKFLOW_OPERATIONS.updateStep, { target, stepId, status: "skipped" }), "not_found");
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.updateStep, { target: { ...target, projectId: "project-b" }, stepId, status: "skipped" }), "not_found");
    await rejectsWith(client.command(WORKFLOW_OPERATIONS.updateStep, { target: { ...target, serverId: "other" }, stepId, status: "skipped" }), "not_found");
    const after = await client.query(WORKFLOW_OPERATIONS.get, { terminalSessionId: identity.sessionId });
    assert.equal(after.workflow.steps[0].status, "not_started");
  } finally {
    await server.close();
  }
});

// workflow titles

// @covers terminal-workflows: A workflow's title names its task
test("a title is given on create or set later, a replacement starts without one, and the template never has one", async () => {
  const server = await composed();
  try {
    const { client } = await server.connect("writer");
    const launched = await client.command(WORKFLOW_OPERATIONS.launch, { target, templateId: template.id });
    assert.equal(launched.workflow.title, "");
    const set = (workflowId, title, where = target) =>
      client.command(WORKFLOW_OPERATIONS.setTitle, { target: where, workflowId, title });
    const titled = await set(launched.workflow.id, "  #35 Login lockout ");
    assert.equal(titled.workflow.title, "#35 Login lockout");
    const created = await client.command(WORKFLOW_OPERATIONS.create, {
      target, templateId: template.id, title: "Given", replaceWorkflowId: launched.workflow.id,
    });
    assert.equal(created.workflow.title, "Given");
    await rejectsWith(set(launched.workflow.id, "Stale"), "not_found");
    const inline = await client.command(WORKFLOW_OPERATIONS.create, {
      target, workflow: { name: "Inline", steps: [{ title: "A" }] }, title: "Inline title", replaceWorkflowId: created.workflow.id,
    });
    assert.equal(inline.workflow.title, "Inline title");
    for (const bad of ["two\nlines", "two\u2028lines", "two\u2029lines", "next\u0085line", "control\u009f", "t".repeat(121), undefined, 7])
      await assert.rejects(set(inline.workflow.id, bad));
    await assert.rejects(set(inline.workflow.id, "T", { ...target, serverId: "other" }));
    await assert.rejects(set(inline.workflow.id, "T", { ...target, projectId: "project-b" }));
    const outside = await server.connect("bound-writer");
    await assert.rejects(outside.client.command(WORKFLOW_OPERATIONS.setTitle, { target, workflowId: inline.workflow.id, title: "T" }));
    const reader = await server.connect("reader");
    await assert.rejects(reader.client.command(WORKFLOW_OPERATIONS.setTitle, { target, workflowId: inline.workflow.id, title: "T" }));
    const again = await client.command(WORKFLOW_OPERATIONS.launch, { target, templateId: template.id, replaceWorkflowId: inline.workflow.id });
    assert.equal(again.workflow.title, "");
    const { templates } = await client.query(WORKFLOW_OPERATIONS.templatesGet, {});
    assert.equal("title" in templates[0], false);
  } finally {
    await server.close();
  }
});
