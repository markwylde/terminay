import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import {
  createMemoryWorkflowTemplateBackend,
  createWorkflowOperationRegistry,
  mcpPrincipalCommandRequest,
  mcpPrincipalQueryRequest,
  OrderedEventJournal,
  WORKFLOW_LIMITS,
  WorkflowStore,
  WorkflowTemplateRepository,
} from "@terminay/server-core";

const {
  CONTROL_PERMISSION_GROUPS,
  ControlCapabilityStore,
  ControlEndpointError,
  createControlEndpoint,
  createTerminalControlAdapter,
  createWorkflowControlAdapter,
  parseCreateWorkflow,
  parseCreateWorkflowTemplate,
  parseGetWorkflow,
  parseSetWorkflowTitle,
  parseTemplateId,
  parseUpdateWorkflowTemplate,
  parseUpdateWorkflowStep,
  serializedSize,
  WORKFLOW_TOOL_LIMITS,
} = await import("../dist/index.js");

const SERVER = "workflow-server";
const sessions = new Map([["session-a", "project-a"], ["session-b", "project-b"]]);

function context(overrides = {}) {
  return {
    terminalSessionId: "session-a",
    projectId: "project-a",
    scope: "write",
    connectionId: "connection-a",
    requestId: "request-a",
    signal: new AbortController().signal,
    ...overrides,
  };
}

/** The workflow service, composed as a host composes it, and its MCP adapter. */
function service({ beforeCommand, store = new WorkflowStore({ sessionProject: (id) => sessions.get(id) }) } = {}) {
  const typed = [];
  const templates = new WorkflowTemplateRepository(createMemoryWorkflowTemplateBackend());
  const registry = createWorkflowOperationRegistry({
    serverId: SERVER,
    templates,
    store,
    eventJournal: new OrderedEventJournal(),
    sessionProject: (sessionId) => sessions.get(sessionId),
    typeText: (_request, target, text) => { typed.push([target.sessionId, text]); },
  });
  const unwrap = (outcome) =>
    typeof outcome === "object" && outcome !== null && "result" in outcome ? outcome.result : outcome;
  const adapter = createWorkflowControlAdapter({
    query: async (operation, payload, signal) =>
      unwrap(await registry.operations.queries[operation](mcpPrincipalQueryRequest(operation, payload, signal))),
    command: async (operation, payload, signal, expectedRevision) => {
      await beforeCommand?.(operation);
      return unwrap(
        await registry.operations.commands[operation](
          mcpPrincipalCommandRequest(operation, payload, signal, expectedRevision),
        ),
      );
    },
    resolveTerminal: (ctx, reference) => {
      const projectId = sessions.get(reference);
      // Project reach: only the caller's own project.
      if (projectId === undefined || (ctx.reach !== "workspace" && projectId !== ctx.projectId))
        throw new ControlEndpointError("terminal_not_found", "The requested terminal is unavailable.");
      return { serverId: SERVER, projectId, sessionId: reference };
    },
  });
  const dispatch = createTerminalControlAdapter({
    adapter: { getMcpCapabilities: () => ({ tools: [] }) },
    workflows: adapter,
  });
  const call = (op, params = {}, ctx = context()) => dispatch({ id: "r", version: 1, op, params }, ctx);
  return { store, typed, call, dispatch, templates };
}

const steps = [{ title: "Propose" }, { title: "Apply", prompt: "Implement it.", icon: "wrench" }];
const failure = (result, code) => {
  assert.equal(result.ok, false, JSON.stringify(result));
  assert.equal(result.error.code, code);
  return result.error;
};

test("a workflow storage refusal stays internal over MCP and leaves the workflow unchanged", async () => {
  const directory = await mkdtemp(join(tmpdir(), "terminay-workflow-storage-"));
  let full = false;
  const store = new WorkflowStore({
    directory,
    fileOps: {
      ...fs,
      writeSync(...args) {
        if (full) throw Object.assign(new Error("ENOSPC: private path"), { code: "ENOSPC", errno: -28, syscall: "write" });
        return fs.writeSync(...args);
      },
    },
  });
  try {
    const { call } = service({ store });
    const created = await call("create_workflow", { name: "Storage", steps });
    assert.equal(created.terminal, "session-a");
    const before = store.get(created.workflow.id);
    let published = 0;
    store.onChange(() => { published += 1; });
    full = true;
    const result = await call("update_workflow_step", { step_id: before.workflow.steps[0].id, status: "running" });
    failure(result, "internal");
    assert.doesNotMatch(JSON.stringify(result), /ENOSPC|private path/);
    assert.deepEqual(store.get(created.workflow.id), before);
    assert.equal(published, 0);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

// 4.2 parsers

test("the parsers bound every field and keep the service's limits", () => {
  assert.deepEqual(
    Object.fromEntries(Object.keys(WORKFLOW_TOOL_LIMITS).map((key) => [key, WORKFLOW_LIMITS[key]])),
    { ...WORKFLOW_TOOL_LIMITS },
  );
  assert.deepEqual(parseGetWorkflow({}), {});
  assert.equal(parseGetWorkflow({ terminal: "" }).ok, false);
  assert.equal(parseCreateWorkflow({ name: "", steps }).ok, false);
  assert.equal(parseCreateWorkflow({ name: "Flow", steps: [] }).ok, false);
  assert.equal(parseCreateWorkflow({ name: "Flow", steps: Array.from({ length: 51 }, () => ({ title: "s" })) }).ok, false);
  assert.equal(parseCreateWorkflow({ name: "Flow", steps: [{ title: "t".repeat(121) }] }).ok, false);
  assert.equal(parseCreateWorkflow({ name: "Flow", steps, replace_workflow_id: "not an id" }).ok, false);
  assert.deepEqual(parseCreateWorkflow({ name: "Flow", steps, replace_workflow_id: "wf-1" }).replaceWorkflowId, "wf-1");
  assert.equal(parseUpdateWorkflowStep({ step_id: "step-1", status: "paused" }).ok, false);
  assert.equal(parseUpdateWorkflowStep({ step_id: "step-1", status: "done", note: "two\nlines" }).ok, false);
  assert.equal(parseUpdateWorkflowStep({ step_id: "step-1", status: "done", note: "x".repeat(201) }).ok, false);
  assert.deepEqual(parseUpdateWorkflowStep({ step_id: "step-1", status: "done", note: "" }), { stepId: "step-1", status: "done", note: "" });
});

// 4.2 adapter, and 4.1 codes reaching the agent with their ids

// @covers terminal-workflows: Workflow MCP tools
test("the tools default to the calling terminal and drive a workflow through its steps", async () => {
  const { call } = service();
  failure(await call("get_workflow"), "no_workflow");
  const created = await call("create_workflow", { name: "Flow", opening_prompt: "Go.", steps });
  assert.equal(created.terminal, "session-a");
  assert.deepEqual(created.workflow.steps.map((step) => step.status), ["not_started", "not_started"]);
  const [first, second] = created.workflow.steps;
  await call("update_workflow_step", { step_id: first.id, status: "running" });
  const active = failure(await call("update_workflow_step", { step_id: second.id, status: "running" }), "step_blocked");
  assert.deepEqual(active.candidates, [first.id]);
  failure(await call("update_workflow_step", { step_id: "step-missing", status: "done" }), "step_not_found");
  const done = await call("update_workflow_step", { step_id: first.id, status: "done", note: "proposal written" });
  assert.equal(done.workflow.steps[0].note, "proposal written");
  // An agent reading back gets every step's icon and times.
  const read = await call("get_workflow");
  assert.equal(read.workflow.steps[1].icon, "wrench");
  assert.equal("icon" in read.workflow.steps[0], false);
  assert.match(read.workflow.steps[0].started_at, /^\d{4}-\d\d-\d\dT/);
  assert.match(read.workflow.steps[0].ended_at, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual([read.workflow.steps[1].started_at, read.workflow.steps[1].ended_at], [null, null]);
  assert.equal(done.resume_step_id, second.id);
  assert.equal(done.unfinished, true);
});

// @covers terminal-workflows: Workflow MCP tools
// @covers workflow-owners: Workflows are one list with owners
test("an agent keeps several workflows in its terminal, and names the one it means", async () => {
  const { call, store } = service();
  const flow = (title) => call("create_workflow", { name: "Flow", title, steps });
  const [one, two] = [await flow("#12"), await flow("#15")];
  const listed = await call("list_workflows");
  assert.deepEqual(listed.workflows.map((each) => [each.id, each.title]), [[one.workflow.id, "#12"], [two.workflow.id, "#15"]]);
  // A step says which workflow it is in; reading needs its name.
  await call("update_workflow_step", { step_id: one.workflow.steps[0].id, status: "done" });
  assert.equal((await call("get_workflow", { workflow_id: one.workflow.id })).workflow.steps[0].status, "done");
  assert.equal((await call("get_workflow", { workflow_id: two.workflow.id })).workflow.steps[0].status, "not_started");
  const unnamed = failure(await call("get_workflow"), "bad_request");
  assert.ok(unnamed.message.includes(one.workflow.id) && unnamed.message.includes(two.workflow.id));
  const url = "https://git.example.test/app/pulls/7";
  const changed = await call("update_workflow", {
    workflow_id: one.workflow.id,
    pull_request_url: url,
    steps: [{ id: one.workflow.steps[0].id, title: "Propose" }, { title: "Docs" }],
  });
  assert.deepEqual(changed.workflow.steps.map((step) => [step.title, step.status]), [["Propose", "done"], ["Docs", "not_started"]]);
  assert.equal(store.get(one.workflow.id).workflow.pullRequestUrl, url);
  failure(await call("update_workflow", { workflow_id: one.workflow.id, pull_request_url: "file:///etc/passwd" }), "bad_request");
  await call("delete_workflow", { workflow_id: one.workflow.id });
  assert.equal(store.get(one.workflow.id), undefined);
  assert.equal((await call("get_workflow")).workflow.id, two.workflow.id);
  failure(await call("create_workflow", { name: "Other", steps, replace_workflow_id: "wf-stale" }), "no_workflow");
  await call("create_workflow", { name: "Other", steps, replace_workflow_id: two.workflow.id });
  assert.deepEqual((await call("list_workflows")).workflows.map((each) => each.name), ["Other"]);
});

test("a terminal outside reach is not found, and its workflow is not disclosed", async () => {
  const { call } = service();
  await call("create_workflow", { name: "Theirs", steps, terminal: "session-b" }, context({ reach: "workspace" }));
  failure(await call("get_workflow", { terminal: "session-b" }), "terminal_not_found");
  failure(await call("update_workflow_step", { terminal: "session-b", step_id: "step-x", status: "done" }), "terminal_not_found");
  failure(await call("get_workflow", { terminal: "session-z" }), "terminal_not_found");
});

const bot = (overrides = {}) =>
  context({ terminalSessionId: "bot:abcdefabcdef:x", projectId: "", reach: "workspace", bot: { botId: "abcdefabcdef" }, ...overrides });

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("a bot reads, changes and deletes a workflow whose terminal is closed", async () => {
  const { call, store } = service();
  const { workflow } = await call("create_workflow", { name: "Left behind", steps }, context());
  sessions.delete("session-a");
  try {
    store.endSession("session-a");
    const listed = await call("list_workflows", {}, bot());
    assert.deepEqual(listed.workflows?.map((each) => each.id), [workflow.id], JSON.stringify(listed));
    const read = await call("get_workflow", { workflow_id: workflow.id }, bot());
    assert.equal(read.workflow?.id, workflow.id, JSON.stringify(read));
    const changed = await call("update_workflow", { workflow_id: workflow.id, title: "#1428" }, bot());
    assert.equal(changed.workflow?.title, "#1428", JSON.stringify(changed));
    const deleted = await call("delete_workflow", { workflow_id: workflow.id }, bot());
    assert.equal(deleted.deleted, workflow.id, JSON.stringify(deleted));
    assert.equal(store.get(workflow.id), undefined);
  } finally {
    sessions.set("session-a", "project-a");
  }
});

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("a bot's workflow is reached with workspace reach, and hidden with project reach", async () => {
  const { call, store } = service();
  const mine = await call("create_workflow", { name: "Mine", steps });
  const theirs = await call("create_workflow", { name: "Theirs", steps, terminal: "session-b" }, context({ reach: "workspace" }));
  const { id: botId } = store.create({ kind: "bot", botId: "abcdefabcdef" }, structuredClone({ ...store.get(mine.workflow.id).workflow, id: "wf-bot" }));
  const hidden = [theirs.workflow.id, botId, "wf-none"];
  for (const id of hidden) {
    const before = store.get(id);
    for (const [op, params] of [
      ["get_workflow", {}],
      ["update_workflow", { title: "Taken" }],
      ["set_workflow_title", { title: "Taken" }],
      ["update_workflow_step", { step_id: "step-x", status: "done" }],
      ["delete_workflow", {}],
    ]) {
      const error = failure(await call(op, { workflow_id: id, ...params }), "no_workflow");
      assert.equal(error.message, "No workflow has that id. List them with list_workflows and all.", op);
    }
    assert.deepEqual(store.get(id), before);
  }
  assert.deepEqual((await call("list_workflows", { all: true })).workflows.map((each) => each.id), [mine.workflow.id]);
  const all = await call("list_workflows", {}, bot());
  assert.deepEqual(all.workflows.map((each) => [each.id, each.terminal, each.bot]), [
    [mine.workflow.id, "session-a", undefined],
    [theirs.workflow.id, "session-b", undefined],
    [botId, undefined, "abcdefabcdef"],
  ]);
  // With a terminal, only that terminal's own.
  failure(await call("get_workflow", { terminal: "session-a", workflow_id: botId }, bot()), "no_workflow");
  await call("delete_workflow", { workflow_id: botId }, bot());
  assert.equal(store.get(botId), undefined);
});

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("a terminal that moved takes its workflow to its new project's reach", async () => {
  const { call } = service();
  const { workflow } = await call("create_workflow", { name: "Moving", steps });
  sessions.set("session-a", "project-b");
  try {
    const inB = context({ terminalSessionId: "session-b", projectId: "project-b" });
    assert.equal((await call("get_workflow", { workflow_id: workflow.id }, inB)).workflow.id, workflow.id);
    failure(await call("get_workflow", { workflow_id: workflow.id }, context()), "no_workflow");
  } finally {
    sessions.set("session-a", "project-a");
  }
});

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("every workflow is listed in pages of 50, cut shorter by size", async () => {
  const { call, store } = service();
  const { workflow } = await call("create_workflow", { name: "Flow", steps });
  store.remove(workflow.id);
  const fill = (count, prefix, contents) => {
    for (let index = 0; index < count; index += 1)
      store.create({ kind: "bot", botId: `bot${prefix}${Math.floor(index / 40)}` }, { ...structuredClone(contents), id: `wf-${prefix}-${index}` });
  };
  fill(60, "a", workflowOf(2));
  const first = await call("list_workflows", { all: true }, bot());
  assert.deepEqual([first.workflows.length, first.next_offset, first.total], [50, 50, 60]);
  const second = await call("list_workflows", { all: true, offset: first.next_offset }, bot());
  assert.deepEqual([second.workflows.length, "next_offset" in second], [10, false]);
  // Fifty of the largest are more than one answer can carry.
  const large = service();
  for (let index = 0; index < 20; index += 1)
    large.store.create({ kind: "bot", botId: "big" }, { ...structuredClone(workflowOf(50, "\u{1F600}".repeat(120), "failed")), id: `wf-big-${index}` });
  let offset = 0;
  const seen = [];
  while (offset !== undefined) {
    const page = await large.call("list_workflows", { all: true, offset }, bot());
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 200 * 1024);
    seen.push(...page.workflows.map((each) => each.id));
    offset = page.next_offset;
  }
  assert.equal(new Set(seen).size, 20);
  failure(await call("list_workflows", { all: true, terminal: "session-a" }), "bad_request");
  failure(await call("list_workflows", { offset: 5 }), "bad_request");
  failure(await call("list_workflows", { all: true, offset: -1 }), "bad_request");
  failure(await call("update_workflow_step", { step_id: "step-1", status: "done" }, bot()), "bad_request");
});

function workflowOf(count, title = "Step", status = "not_started") {
  return {
    name: "Flow", title: "", openingPrompt: "", templateId: null, createdAt: 1, pullRequestUrl: "",
    steps: Array.from({ length: count }, (_, index) => ({
      id: `step-${index}`, title, prompt: "", icon: "", after: [], status, note: "", startedAt: null, endedAt: null,
    })),
  };
}

// @covers terminal-workflows: Workflow MCP tools reach any workflow by its id
test("a workflow that could not be restored is listed and can only be deleted", async () => {
  const directory = await mkdtemp(join(tmpdir(), "terminay-workflow-unreadable-"));
  try {
    const written = new WorkflowStore({ directory });
    written.create({ kind: "bot", botId: "abcdefabcdef" }, { ...workflowOf(1), id: "wf-broken" });
    for (const entry of fs.readdirSync(join(directory, "owners"), { recursive: true }))
      if (/\.json/u.test(entry)) fs.writeFileSync(join(directory, "owners", entry), "{");
    const store = new WorkflowStore({ directory });
    store.restore([]);
    const { call } = service({ store });
    const listed = await call("list_workflows", {}, bot());
    assert.deepEqual(listed.workflows, [{ id: "wf-broken", unreadable: true, bot: "abcdefabcdef" }]);
    for (const [op, params] of [["get_workflow", {}], ["update_workflow", { title: "x" }], ["update_workflow_step", { step_id: "step-0", status: "done" }]])
      failure(await call(op, { workflow_id: "wf-broken", ...params }, bot()), "no_workflow");
    await call("delete_workflow", { workflow_id: "wf-broken" }, bot());
    assert.deepEqual((await call("list_workflows", {}, bot())).workflows, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("no_workflow reaches the agent unchanged", async () => {
  const { call } = service();
  failure(await call("update_workflow_step", { step_id: "step-1", status: "done" }), "no_workflow");
});

// @covers terminal-workflows: Workflow tools for chats
test("a chat must name a terminal; naming one within reach works", async () => {
  const { call } = service();
  const chat = context({ terminalSessionId: "chat:c1", projectId: "project-a", chat: { chatId: "c1" } });
  failure(await call("get_workflow", {}, chat), "bad_request");
  failure(await call("create_workflow", { name: "Flow", steps }, chat), "bad_request");
  const created = await call("create_workflow", { name: "Flow", steps, terminal: "session-a" }, chat);
  assert.equal(created.terminal, "session-a");
  assert.equal((await call("get_workflow", { terminal: "session-a" }, chat)).workflow.id, created.workflow.id);
});

// 4.3 groups and capabilities

test("get_workflow is Read terminals; create and update are Full terminal management", () => {
  assert.equal(CONTROL_PERMISSION_GROUPS.get_workflow, "terminalsRead");
  assert.equal(CONTROL_PERMISSION_GROUPS.create_workflow, "terminalsManage");
  assert.equal(CONTROL_PERMISSION_GROUPS.update_workflow_step, "terminalsManage");
});

// @covers terminal-workflows: Workflow tools for chats
test("a project chat is offered the workflow tools, which need no calling terminal", async () => {
  const tools = ["get_workflow", "create_workflow", "update_workflow_step", "show_window"];
  const report = (workflows) =>
    createTerminalControlAdapter({
      adapter: { getMcpCapabilities: () => ({ tools: tools.map((tool) => ({ tool, available: true })) }) },
      ...(workflows
        ? { workflows: createWorkflowControlAdapter({ query: async () => null, command: async () => null, resolveTerminal: () => ({}) }) }
        : {}),
    });
  const chat = context({ terminalSessionId: "chat:c1", chat: { chatId: "c1" } });
  const available = (result) => Object.fromEntries((result.result ?? result).tools.map((entry) => [entry.tool, entry.available]));
  const offered = available(await report(true)({ id: "r", version: 1, op: "get_mcp_capabilities", params: {} }, chat));
  assert.deepEqual(offered, { get_workflow: true, create_workflow: true, update_workflow_step: true, show_window: false });
  const absent = available(await report(false)({ id: "r", version: 1, op: "get_mcp_capabilities", params: {} }, context()));
  assert.equal(absent.get_workflow, false);
});

// 4.4 the size bound fits the ordinary frames, end to end through stdio

function stepsOfSize(target, unit) {
  const list = Array.from({ length: 50 }, (_, index) => ({ title: `Step ${index}`, prompt: "", icon: "" }));
  const content = { name: "Sized", openingPrompt: "", steps: list };
  for (let index = 0; serializedSize(content) + Buffer.byteLength(JSON.stringify(unit)) <= target; index += 1) {
    const step = list[index % 50];
    if (Buffer.byteLength(step.prompt + unit) > WORKFLOW_TOOL_LIMITS.maxPromptBytes) continue;
    step.prompt += unit;
  }
  for (let at = 0; serializedSize(content) < target; at = (at + 1) % 50)
    if (Buffer.byteLength(list[at].prompt) < WORKFLOW_TOOL_LIMITS.maxPromptBytes) list[at].prompt += "a";
  assert.equal(serializedSize(content), target);
  return list;
}

async function withStdio(run) {
  const { dispatch } = service();
  const directory = await mkdtemp(join(tmpdir(), "terminay-workflow-tools-"));
  const socketPath = join(directory, "control.sock");
  const capabilities = new ControlCapabilityStore();
  const endpoint = createControlEndpoint({ socketPath, capabilities, dispatch, onError: () => {} });
  await endpoint.start();
  const lease = capabilities.mint("session-a", "project-a");
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [fileURLToPath(new URL("../dist/mcpEntry.js", import.meta.url))],
    env: { ...process.env, TERMINAY_CONTROL_SOCKET: socketPath, TERMINAY_CONTROL_TOKEN: lease.token },
    stderr: "pipe",
  });
  const client = new Client({ name: "workflow-tools-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    await run(client);
  } finally {
    await client.close().catch(() => {});
    await endpoint.stop();
  }
}

const parsed = (result) => JSON.parse(result.content[0].text.slice(result.content[0].text.indexOf("\n") + 1));

test("a 56 KiB workflow of prose or of escapes travels in full, and 56 KiB + 1 byte is refused with its size", async () => {
  await withStdio(async (client) => {
    const limit = WORKFLOW_TOOL_LIMITS.maxSerializedBytes;
    let replace;
    for (const unit of ["plain prose. ", "\"\\\t\n\r\"\\"]) {
      const list = stepsOfSize(limit, unit);
      const created = await client.callTool({
        name: "create_workflow",
        arguments: { name: "Sized", steps: list, ...(replace === undefined ? {} : { replace_workflow_id: replace }) },
      });
      assert.notEqual(created.isError, true, created.content[0].text);
      replace = parsed(created).workflow.id;
      const read = parsed(await client.callTool({ name: "get_workflow", arguments: {} }));
      assert.deepEqual(read.workflow.steps.map((step) => step.prompt ?? ""), list.map((step) => step.prompt));
      const over = structuredClone(list);
      over[over.findIndex((step) => Buffer.byteLength(step.prompt) < WORKFLOW_TOOL_LIMITS.maxPromptBytes)].prompt += "a";
      const refused = await client.callTool({ name: "create_workflow", arguments: { name: "Sized", steps: over, replace_workflow_id: replace } });
      assert.equal(refused.isError, true);
      assert.match(refused.content[0].text, new RegExp(`${limit + 1} bytes`));
      assert.match(refused.content[0].text, /bad_request/);
    }
  });
});

// @covers terminal-workflows: Workflow errors reach the agent intact
test("a workflow refusal reaches the agent through stdio with its code and id", async () => {
  await withStdio(async (client) => {
    const none = await client.callTool({ name: "get_workflow", arguments: {} });
    assert.equal(none.isError, true);
    assert.match(none.content[0].text, /^no_workflow: /);
    const created = parsed(await client.callTool({ name: "create_workflow", arguments: { name: "Flow", steps } }));
    const [first, second] = created.workflow.steps;
    const roundTrip = parsed(await client.callTool({ name: "get_workflow", arguments: {} }));
    assert.equal(roundTrip.workflow.steps[1].icon, "wrench");
    assert.deepEqual([roundTrip.workflow.steps[0].started_at, roundTrip.workflow.steps[0].ended_at], [null, null]);
    await client.callTool({ name: "update_workflow_step", arguments: { step_id: first.id, status: "needs_input", note: "Which branch?" } });
    const refused = await client.callTool({ name: "update_workflow_step", arguments: { step_id: second.id, status: "running" } });
    assert.equal(refused.isError, true);
    assert.match(refused.content[0].text, /^step_blocked: /);
    assert.deepEqual(refused.structuredContent.error, { code: "step_blocked", message: refused.structuredContent.error.message, candidates: [first.id] });
    const gone = await client.callTool({ name: "update_workflow", arguments: { workflow_id: "wf-none", title: "x" } });
    assert.match(gone.content[0].text, /^no_workflow: /);
  });
});

// Workflow templates over MCP (mcp-workflow-templates)

const templateSteps = [{ title: "Review" }, { title: "Fix", prompt: "Fix the findings.", icon: "bug" }];

test("the template parsers bound their fields and keep template_id apart from inline content", () => {
  assert.equal(parseTemplateId({ template_id: "not an id" }).ok, false);
  assert.deepEqual(parseTemplateId({ template_id: "tpl-1" }), { templateId: "tpl-1" });
  assert.equal(parseCreateWorkflowTemplate({ name: "T", steps: [] }).ok, false);
  assert.equal(parseCreateWorkflowTemplate({ name: "T", steps: templateSteps, category: "two\nlines" }).ok, false);
  assert.equal(parseCreateWorkflowTemplate({ name: "T", steps: templateSteps, category: "c".repeat(65) }).ok, false);
  assert.equal(parseCreateWorkflowTemplate({ name: "T", steps: templateSteps, description: "d".repeat(1025) }).ok, false);
  assert.deepEqual(parseCreateWorkflowTemplate({ name: "T", steps: templateSteps, category: "  Shipping " }).category, "Shipping");
  assert.equal(parseUpdateWorkflowTemplate({ template_id: "tpl-1" }).ok, false);
  assert.deepEqual(parseUpdateWorkflowTemplate({ template_id: "tpl-1", description: "" }), { templateId: "tpl-1", description: "" });
  assert.equal(parseUpdateWorkflowTemplate({ template_id: "tpl-1", steps: [{ id: "bad id", title: "x" }] }).ok, false);
  assert.deepEqual(parseCreateWorkflow({ template_id: "tpl-1" }), { templateId: "tpl-1" });
  assert.equal(parseCreateWorkflow({ template_id: "tpl-1", steps }).ok, false);
  assert.equal(parseCreateWorkflow({ template_id: "tpl-1", name: "Flow" }).ok, false);
});

// @covers terminal-workflows: Workflow template MCP tools
test("an agent creates, reads, updates, lists, and deletes a template, which never touches a terminal", async () => {
  const { call, templates, typed, store } = service();
  const created = await call("create_workflow_template", {
    name: "Review",
    category: "Quality",
    description: "Review then fix.",
    opening_prompt: "Review the branch.",
    steps: templateSteps,
  });
  const id = created.template.id;
  assert.match(id, /^tpl-/);
  assert.equal(created.template.category, "Quality");
  assert.deepEqual(created.template.steps.map((step) => step.title), ["Review", "Fix"]);
  assert.equal("status" in created.template.steps[0], false);
  assert.equal(store.get("session-a"), undefined);
  assert.deepEqual(typed, []);

  const listed = await call("list_workflow_templates");
  assert.deepEqual(listed.categories, ["Quality"]);
  assert.deepEqual(listed.templates, [{ id, name: "Review", description: "Review then fix.", category: "Quality", step_count: 2 }]);

  // A partial update keeps every other field; a retitled step keeps its id.
  const read = await call("get_workflow_template", { template_id: id });
  const [review, fix] = read.template.steps;
  const described = await call("update_workflow_template", { template_id: id, description: "Changed." });
  assert.equal(described.template.description, "Changed.");
  assert.equal(described.template.opening_prompt, "Review the branch.");
  assert.deepEqual(described.template.steps.map((step) => step.id), [review.id, fix.id]);
  const retitled = await call("update_workflow_template", {
    template_id: id,
    steps: [{ id: review.id, title: "Review" }, { id: fix.id, title: "Fix it", prompt: fix.prompt, icon: fix.icon }, { title: "Ship" }],
  });
  assert.deepEqual(retitled.template.steps.slice(0, 2).map((step) => step.id), [review.id, fix.id]);
  assert.equal(retitled.template.steps[1].title, "Fix it");
  assert.notEqual(retitled.template.steps[2].id, review.id);

  // Categories are matched by name, ignoring case.
  const moved = await call("update_workflow_template", { template_id: id, category: "quality" });
  assert.equal(moved.template.category, "Quality");
  assert.deepEqual((await templates.load()).categories, ["Quality"]);

  const deleted = await call("delete_workflow_template", { template_id: id });
  assert.deepEqual(deleted, { deleted: id, name: "Review" });
  assert.deepEqual((await templates.load()).templates, []);
  assert.deepEqual((await templates.load()).categories, ["Quality"]);
});

// @covers terminal-workflows: Workflow template MCP tools
test("an unknown template id is template_not_found and creates nothing", async () => {
  const { call, templates } = service();
  for (const [op, params] of [
    ["get_workflow_template", {}],
    ["update_workflow_template", { name: "New" }],
    ["delete_workflow_template", {}],
    ["create_workflow", {}],
  ]) {
    const error = failure(await call(op, { template_id: "tpl-missing", ...params }), "template_not_found");
    assert.deepEqual(error.candidates, ["tpl-missing"], op);
  }
  assert.deepEqual((await templates.load()).templates, []);
});

test("an invalid template is bad_request and nothing is saved", async () => {
  const { call, templates } = service();
  failure(await call("create_workflow_template", { name: "T", steps: [{ title: " " }] }), "bad_request");
  assert.deepEqual((await templates.load()).templates, []);
});

// @covers terminal-workflows: Template changes over MCP share the Settings path
test("an update retries over a concurrent edit and keeps both", async () => {
  let interfere;
  const { call, templates } = service({ beforeCommand: async () => { await interfere?.(); } });
  const a = (await call("create_workflow_template", { name: "A", steps: templateSteps })).template;
  const b = (await call("create_workflow_template", { name: "B", steps: templateSteps })).template;
  // A user saves template A in Settings between the agent's read and write.
  interfere = async () => {
    interfere = undefined;
    const stored = (await templates.load()).templates.find((item) => item.id === a.id);
    await templates.apply({ command: { type: "upsert", template: { ...stored, name: "A from Settings" } } });
  };
  const updated = await call("update_workflow_template", { template_id: b.id, name: "B from agent" });
  assert.equal(updated.template.name, "B from agent");
  const names = (await templates.load()).templates.map((item) => item.name);
  assert.deepEqual(names, ["A from Settings", "B from agent"]);
});

test("an update of a template deleted meanwhile does not re-create it", async () => {
  let interfere;
  const { call, templates } = service({ beforeCommand: async () => { await interfere?.(); } });
  const a = (await call("create_workflow_template", { name: "A", steps: templateSteps })).template;
  interfere = async () => {
    interfere = undefined;
    await templates.apply({ command: { type: "remove", templateId: a.id } });
  };
  failure(await call("update_workflow_template", { template_id: a.id, name: "Back" }), "template_not_found");
  assert.deepEqual((await templates.load()).templates, []);
});

// @covers terminal-workflows: Templates and workflows are distinct on the MCP surface
test("create_workflow copies a template into the terminal and types nothing", async () => {
  const { call, typed, templates } = service();
  const template = (await call("create_workflow_template", { name: "Review", opening_prompt: "Go.", steps: templateSteps })).template;
  const created = await call("create_workflow", { template_id: template.id });
  assert.equal(created.workflow.name, "Review");
  assert.equal(created.workflow.opening_prompt, "Go.");
  assert.equal(created.workflow.template_id, template.id);
  assert.deepEqual(created.workflow.steps.map((step) => [step.title, step.status]), [["Review", "not_started"], ["Fix", "not_started"]]);
  assert.equal(created.workflow.steps.some((step, index) => step.id === template.steps[index].id), false);
  assert.deepEqual(typed, []);
  // Later edits to the template leave the workflow alone, and step reports leave the template alone.
  await call("update_workflow_template", { template_id: template.id, steps: [{ title: "Renamed" }] });
  await call("update_workflow_step", { step_id: created.workflow.steps[0].id, status: "done" });
  const read = await call("get_workflow");
  assert.equal(read.workflow.steps[0].title, "Review");
  assert.deepEqual((await templates.load()).templates[0].steps.map((step) => step.title), ["Renamed"]);
  // An inline workflow records no template.
  const inline = await call("create_workflow", { name: "Flow", steps, replace_workflow_id: created.workflow.id });
  assert.equal(inline.workflow.template_id, null);
  // template_id with steps is refused before anything changes.
  failure(await call("create_workflow", { template_id: template.id, steps, replace_workflow_id: inline.workflow.id }), "bad_request");
  assert.equal((await call("get_workflow")).workflow.id, inline.workflow.id);
});

test("template reads are Read terminals and writes are Workflow templates, from either reach", async () => {
  for (const op of ["list_workflow_templates", "get_workflow_template"])
    assert.equal(CONTROL_PERMISSION_GROUPS[op], "terminalsRead", op);
  for (const op of ["create_workflow_template", "update_workflow_template", "delete_workflow_template"])
    assert.equal(CONTROL_PERMISSION_GROUPS[op], "workflowTemplates", op);
  const { call } = service();
  // A project-reach terminal and a project chat may both save templates.
  const created = await call("create_workflow_template", { name: "T", steps: templateSteps }, context({ reach: "project" }));
  assert.match(created.template.id, /^tpl-/);
  const chat = context({ terminalSessionId: "chat:c1", chat: { chatId: "c1" } });
  assert.equal((await call("list_workflow_templates", {}, chat)).templates.length, 1);
});

test("template_not_found reaches the agent through stdio, and every description names its noun", async () => {
  await withStdio(async (client) => {
    const missing = await client.callTool({ name: "delete_workflow_template", arguments: { template_id: "tpl-gone" } });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, /^template_not_found: /);
    assert.deepEqual(missing.structuredContent.error.candidates, ["tpl-gone"]);
    const { tools } = await client.listTools();
    const description = (name) => tools.find((tool) => tool.name === name).description;
    for (const name of ["list_workflow_templates", "get_workflow_template", "create_workflow_template", "update_workflow_template", "delete_workflow_template"])
      assert.match(description(name), /^A workflow template is a reusable definition/, name);
    for (const name of ["list_workflows", "get_workflow", "create_workflow", "update_workflow", "delete_workflow", "update_workflow_step", "set_workflow_title"])
      assert.match(description(name), /^A workflow is a checklist attached to a terminal/, name);
    assert.equal(tools.filter((tool) => /workflow/.test(tool.name) && !/workflow_template/.test(tool.name)).every((tool) => !/template/.test(tool.name)), true);
  });
});

// skip-workflow-steps

test("an agent skips a step with a reason, and a workflow of done and skipped steps is finished", async () => {
  const { call } = service();
  assert.deepEqual(parseUpdateWorkflowStep({ step_id: "step-1", status: "skipped", note: "n/a" }), { stepId: "step-1", status: "skipped", note: "n/a" });
  const created = await call("create_workflow", { name: "Flow", opening_prompt: "Go.", steps });
  const [first, second] = created.workflow.steps;
  await call("update_workflow_step", { step_id: first.id, status: "done", note: "ok" });
  const skipped = await call("update_workflow_step", { step_id: second.id, status: "skipped", note: "not a visual change" });
  assert.equal(skipped.workflow.steps[1].status, "skipped");
  assert.equal(skipped.workflow.steps[1].note, "not a visual change");
  assert.equal(skipped.unfinished, false);
  assert.equal(skipped.resume_step_id, null);
  const read = await call("get_workflow");
  assert.equal(read.workflow.steps[1].status, "skipped");
});

// Step dependencies (ADR-0128)

test("an agent creates parallel steps by naming earlier steps in after", async () => {
  const { call } = service();
  const created = await call("create_workflow", {
    name: "Reviews",
    steps: [
      { id: "a", title: "Propose" },
      { id: "b", title: "Codex review", after: ["a"] },
      { id: "c", title: "Spec review", after: ["a"] },
      { title: "Amend", after: ["b", "c"] },
    ],
  });
  const [propose, codex, spec, amend] = created.workflow.steps;
  for (const item of created.workflow.steps) assert.match(item.id, /^step-/u);
  assert.deepEqual(codex.after, [propose.id]);
  assert.deepEqual(spec.after, [propose.id]);
  assert.deepEqual(amend.after, [codex.id, spec.id]);
  assert.deepEqual(created.ready_step_ids, [propose.id]);
  await call("update_workflow_step", { step_id: propose.id, status: "done" });
  await call("update_workflow_step", { step_id: codex.id, status: "running" });
  await call("update_workflow_step", { step_id: spec.id, status: "running" });
  const blocked = failure(await call("update_workflow_step", { step_id: amend.id, status: "running" }), "step_blocked");
  assert.deepEqual(blocked.candidates, [codex.id, spec.id]);
  const read = await call("get_workflow");
  assert.deepEqual(read.workflow.steps.filter((item) => item.status === "running").map((item) => item.id), [codex.id, spec.id]);
});

test("after naming a step that is not earlier in the call, or repeating an id, is bad_request", async () => {
  const { call } = service();
  failure(await call("create_workflow", { name: "Bad", steps: [{ id: "a", title: "A" }, { title: "B", after: ["z"] }] }), "bad_request");
  failure(await call("create_workflow", { name: "Bad", steps: [{ id: "a", title: "A", after: ["b"] }, { id: "b", title: "B" }] }), "bad_request");
  failure(await call("create_workflow", { name: "Bad", steps: [{ id: "a", title: "A" }, { title: "B", after: ["a", "a"] }] }), "bad_request");
  failure(await call("create_workflow_template", { name: "Bad", steps: [{ id: "review", title: "A" }, { id: "review", title: "B" }] }), "bad_request");
  failure(await call("get_workflow"), "no_workflow");
  assert.equal(parseCreateWorkflow({ name: "Flow", steps: [{ id: "x".repeat(65), title: "A" }] }).ok, false);
});

test("a template keeps its dependencies through get and an update of one title", async () => {
  const { call } = service();
  const created = await call("create_workflow_template", {
    name: "Reviews",
    steps: [{ id: "p", title: "Propose" }, { id: "r1", title: "Review one", after: ["p"] }, { id: "r2", title: "Review two", after: ["p"] }],
  });
  const read = await call("get_workflow_template", { template_id: created.template.id });
  const [propose, one, two] = read.template.steps;
  assert.deepEqual([one.after, two.after], [[propose.id], [propose.id]]);
  assert.equal("ready_step_ids" in read, false);
  const retitled = read.template.steps.map((item, index) => (index === 1 ? { ...item, title: "First review" } : item));
  const updated = await call("update_workflow_template", { template_id: created.template.id, steps: retitled });
  assert.deepEqual(updated.template.steps, retitled);
});

test("long request ids count against the 56 KiB bound through stdio, inside the frame", async () => {
  await withStdio(async (client) => {
    const limit = WORKFLOW_TOOL_LIMITS.maxSerializedBytes;
    const alias = (index) => `${"a".repeat(60)}${String(index).padStart(4, "0")}`;
    const build = (bytes) => ({
      name: "Aliases",
      steps: Array.from({ length: 50 }, (_, index) => ({
        id: alias(index),
        title: `S${index}`,
        prompt: "p".repeat(bytes),
        after: index < 4 ? [] : [alias(index - 1), alias(index - 2), alias(index - 3), alias(index - 4)],
      })),
    });
    const size = (args) => Buffer.byteLength(JSON.stringify({ name: args.name, openingPrompt: "", steps: args.steps.map(({ id, title, prompt, after }) => ({ id, title, prompt, icon: "", after })) }));
    let bytes = 0;
    while (size(build(bytes + 1)) <= limit) bytes += 1;
    const fits = await client.callTool({ name: "create_workflow", arguments: build(bytes) });
    assert.notEqual(fits.isError, true, fits.content[0].text);
    assert.equal(parsed(fits).workflow.steps[49].after.length, 4);
    const over = await client.callTool({ name: "create_workflow", arguments: { ...build(bytes + 1), replace_workflow_id: parsed(fits).workflow.id } });
    assert.equal(over.isError, true);
    assert.match(over.content[0].text, /^bad_request: .*bytes/u);
  });
});

// workflow titles

test("a title is parsed as one bounded line, and set_workflow_title needs the workflow's id", () => {
  assert.equal(parseCreateWorkflow({ template_id: "tpl-1", title: "  Ship " }).title, "Ship");
  assert.equal(parseCreateWorkflow({ name: "Flow", steps, title: "Ship" }).title, "Ship");
  const emoji = "\u{1F600}".repeat(120);
  assert.equal(parseSetWorkflowTitle({ workflow_id: "wf-1", title: emoji }).title, emoji);
  assert.deepEqual(parseSetWorkflowTitle({ terminal: "t", workflow_id: "wf-1", title: " " }), { terminal: "t", workflowId: "wf-1", title: "" });
  for (const title of [`${emoji}x`, "two\nlines", "bell\u0007", "two\u2028lines", "two\u2029lines", "next\u0085line", "control\u009f", 7, null]) {
    assert.equal(parseCreateWorkflow({ name: "Flow", steps, title }).error?.code, "bad_request");
    assert.equal(parseSetWorkflowTitle({ workflow_id: "wf-1", title }).error?.code, "bad_request");
  }
  assert.equal(parseSetWorkflowTitle({ workflow_id: "wf-1" }).error?.code, "bad_request");
  assert.equal(parseSetWorkflowTitle({ title: "T" }).error?.code, "bad_request");
  assert.equal(CONTROL_PERMISSION_GROUPS.set_workflow_title, "terminalsManage");
});

// @covers terminal-workflows: Agents are asked to title a workflow
test("every result asks for a title while an unfinished workflow has none, in fixed words", async () => {
  const { call } = service();
  const created = await call("create_workflow", { name: "Flow <x>", steps });
  const hint = created.title_hint;
  assert.match(hint, /set_workflow_title/);
  assert.equal("title" in created.workflow, false);
  assert.equal((await call("get_workflow")).title_hint, hint);
  const [first, second] = created.workflow.steps;
  assert.equal((await call("update_workflow_step", { step_id: first.id, status: "running" })).title_hint, hint);
  const workflow_id = created.workflow.id;
  const titled = await call("set_workflow_title", { workflow_id, title: "#35 Login lockout" });
  assert.equal(titled.workflow.title, "#35 Login lockout");
  assert.equal("title_hint" in titled, false);
  assert.equal("title_hint" in (await call("get_workflow")), false);
  assert.equal((await call("set_workflow_title", { workflow_id, title: "" })).title_hint, hint);
  await call("update_workflow_step", { step_id: first.id, status: "done" });
  const finished = await call("update_workflow_step", { step_id: second.id, status: "skipped" });
  assert.equal("title_hint" in finished, false);
  assert.equal((await call("update_workflow_step", { step_id: second.id, status: "not_started" })).title_hint, hint);
  // Other text in another workflow: the same words.
  const other = await call("create_workflow", { name: "Other", steps, replace_workflow_id: workflow_id });
  assert.equal(other.title_hint, hint);
  const given = await call("create_workflow", { name: "Third", steps, title: "Given", replace_workflow_id: other.workflow.id });
  assert.equal(given.workflow.title, "Given");
  assert.equal("title_hint" in given, false);
});

test("a title for another workflow, none, or an unreachable terminal is refused", async () => {
  const { call } = service();
  failure(await call("set_workflow_title", { workflow_id: "wf-1", title: "T" }), "no_workflow");
  const created = await call("create_workflow", { name: "Flow", steps });
  failure(await call("set_workflow_title", { workflow_id: "wf-old", title: "T" }), "no_workflow");
  assert.equal("title" in (await call("get_workflow")).workflow, false);
  failure(await call("set_workflow_title", { terminal: "session-b", workflow_id: created.workflow.id, title: "T" }), "terminal_not_found");
});

test("a maximal workflow travels with the longest title, a quote-heavy one, and the hint", async () => {
  await withStdio(async (client) => {
    const list = stepsOfSize(WORKFLOW_TOOL_LIMITS.maxSerializedBytes, "\"\\\t\n\r\"\\");
    const created = await client.callTool({ name: "create_workflow", arguments: { name: "Sized", steps: list } });
    assert.notEqual(created.isError, true, created.content[0].text);
    const { workflow, title_hint } = parsed(created);
    assert.match(title_hint, /set_workflow_title/);
    for (const title of ["\u{1F600}".repeat(120), "\"\\".repeat(60)]) {
      const set = await client.callTool({ name: "set_workflow_title", arguments: { workflow_id: workflow.id, title } });
      assert.notEqual(set.isError, true, set.content[0].text);
      const read = parsed(await client.callTool({ name: "get_workflow", arguments: {} }));
      assert.equal(read.workflow.title, title);
      assert.deepEqual(read.workflow.steps.map((step) => step.prompt ?? ""), list.map((step) => step.prompt));
    }
    // The title also fits beside maximal content in the create request frame.
    const title = "\u{1F600}".repeat(120);
    const replaced = await client.callTool({ name: "create_workflow", arguments: {
      name: "Sized", steps: list, title, replace_workflow_id: workflow.id,
    } });
    assert.notEqual(replaced.isError, true, replaced.content[0].text);
    assert.equal(parsed(replaced).workflow.title, title);
    const reread = parsed(await client.callTool({ name: "get_workflow", arguments: {} }));
    assert.equal(reread.workflow.title, title);
    assert.deepEqual(reread.workflow.steps.map((step) => step.prompt ?? ""), list.map((step) => step.prompt));
    const { tools } = await client.listTools();
    for (const name of ["create_workflow", "set_workflow_title"])
      assert.match(tools.find((tool) => tool.name === name).description, /naming the task.*not the routine/u, name);
  });
});
