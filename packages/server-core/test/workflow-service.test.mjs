import assert from "node:assert/strict";
import * as fs from "node:fs";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  applyStepUpdate,
  createMemoryWorkflowTemplateBackend,
  createWorkflowTemplateFileBackend,
  editWorkflow,
  isUnfinished,
  resumeStepId,
  serializedWorkflowSize,
  validateTemplate,
  validateWorkflowInput,
  validateWorkflowTitle,
  WORKFLOW_LAUNCH_INSTRUCTION,
  WORKFLOW_LIMITS,
  WORKFLOW_RESUME_INSTRUCTION,
  WorkflowStore,
  WorkflowTemplateRepository,
  workflowFileName,
  workflowLaunchText,
  workflowResumeText,
} from "../dist/index.js";
import { typedWorkflowGoal } from "@terminay/protocol";

const T = (sessionId) => ({ kind: "terminal", sessionId });
const B = (botId) => ({ kind: "bot", botId });
const b64 = (id) => Buffer.from(id).toString("base64url");
const fileOf = (directory, sessionId, id) => join(directory, "owners", `t-${b64(sessionId)}`, workflowFileName(id));
const titled = (store, id, title) => store.change(id, (workflow) => (workflow.title === title ? workflow : editWorkflow(workflow, { title })));
const finish = (store, id) => { for (const item of store.get(id).workflow.steps) store.updateStep(id, item.id, "done"); };
const root = () => mkdtempSync(join(tmpdir(), "terminay-workflows-"));
const step = (title, extra = {}) => ({ title, prompt: `do ${title}`, ...extra });
const template = (extra = {}) => ({
  id: "tpl-standard",
  name: "Standard flow",
  description: "",
  category: "",
  openingPrompt: "Ship the feature.",
  steps: [step("Propose"), step("Apply"), step("Verify")],
  ...extra,
});
const code = (value) => (error) => error?.code === value;

function workflowOf(steps) {
  return {
    id: "wf-1",
    name: "Flow",
    title: "",
    openingPrompt: "",
    templateId: null,
    createdAt: 0,
    steps: steps.map(([id, status, extra = {}]) => ({
      id,
      title: id,
      prompt: "",
      icon: "",
      after: [],
      status,
      note: "",
      startedAt: null,
      endedAt: null,
      ...extra,
    })),
  };
}

// 1.2 normalisation and bounds

// @covers terminal-workflows: Workflow templates
test("templates assign ids to new steps, allow duplicate titles, and map unknown icons to none", () => {
  const value = validateTemplate(template({ steps: [step("Same", { icon: "rocket-ship" }), step("Same", { icon: "flask" })] }));
  assert.equal(value.steps.length, 2);
  assert.notEqual(value.steps[0].id, value.steps[1].id);
  assert.equal(value.steps[0].icon, "");
  assert.equal(value.steps[1].icon, "flask");
});

test("a renamed step keeps its id", () => {
  const first = validateTemplate(template());
  const renamed = structuredClone(first);
  renamed.steps[1].title = "Apply the change";
  const second = validateTemplate(renamed, new Set(first.steps.map((item) => item.id)));
  assert.deepEqual(second.steps.map((item) => item.id), first.steps.map((item) => item.id));
  assert.equal(second.steps[1].title, "Apply the change");
});

test("an empty template, an empty name, and an empty step title are refused", () => {
  assert.throws(() => validateTemplate(template({ steps: [] })), code("invalid_workflow"));
  assert.throws(() => validateTemplate(template({ name: "  " })), code("invalid_workflow"));
  assert.throws(() => validateTemplate(template({ steps: [step("")] })), code("invalid_workflow"));
});

// @covers terminal-workflows: Workflow size bounds
test("each field bound is refused, never truncated", () => {
  assert.throws(() => validateTemplate(template({ name: "n".repeat(121) })), code("invalid_workflow"));
  assert.throws(() => validateTemplate(template({ steps: [step("t".repeat(121))] })), code("invalid_workflow"));
  assert.throws(() => validateTemplate(template({ openingPrompt: "p".repeat(8193) })), code("invalid_workflow"));
  assert.throws(
    () => validateTemplate(template({ steps: Array.from({ length: 51 }, (_, index) => step(`s${index}`)) })),
    code("invalid_workflow"),
  );
  assert.equal(validateTemplate(template({ name: "n".repeat(120) })).name, "n".repeat(120));
});

/** Fifty steps whose serialized size is exactly `target` bytes. */
function contentOfSize(target, unit) {
  const steps = Array.from({ length: 50 }, (_, index) => ({ title: `Step ${index}`, prompt: "", icon: "" }));
  const content = { name: "Sized", openingPrompt: "", steps };
  // Grow prompts with escape-heavy text, then pad with plain bytes.
  let index = 0;
  while (serializedWorkflowSize(content) + Buffer.byteLength(JSON.stringify(unit)) < target) {
    const next = steps[index % 50].prompt + unit;
    if (Buffer.byteLength(next) > WORKFLOW_LIMITS.maxPromptBytes) break;
    steps[index % 50].prompt = next;
    index += 1;
  }
  for (let at = 0; serializedWorkflowSize(content) < target; at = (at + 1) % 50)
    if (Buffer.byteLength(steps[at].prompt) < WORKFLOW_LIMITS.maxPromptBytes) steps[at].prompt += "a";
  return content;
}

// @covers terminal-workflows: Workflow size bounds
test("the serialized bound counts JSON escaping: 56 KiB passes and 56 KiB + 1 byte is refused with the size", () => {
  const limit = WORKFLOW_LIMITS.maxSerializedBytes;
  for (const unit of ["\"\\\t\n\r", "plain prose. "]) {
    const exact = contentOfSize(limit, unit);
    assert.equal(serializedWorkflowSize(exact), limit);
    const accepted = validateWorkflowInput(exact);
    assert.deepEqual(accepted.steps.map((item) => item.prompt), exact.steps.map((item) => item.prompt));
    const over = structuredClone(exact);
    const at = over.steps.findIndex((item) => Buffer.byteLength(item.prompt) < WORKFLOW_LIMITS.maxPromptBytes);
    over.steps[at].prompt += "a";
    assert.equal(serializedWorkflowSize(over), limit + 1);
    assert.throws(
      () => validateWorkflowInput(over),
      (error) => error.code === "invalid_workflow" && error.details?.size === limit + 1,
    );
  }
});

test("an agent-supplied step id is never kept", () => {
  const value = validateWorkflowInput({ name: "Agent", steps: [{ id: "step-mine", title: "One" }] });
  assert.notEqual(value.steps[0].id, "step-mine");
});

// 1.3 template repository

// @covers terminal-workflows: Server-owned revisioned template state
test("the template repository conflicts on a stale revision and keeps order across reload", async () => {
  const directory = root();
  const repository = new WorkflowTemplateRepository(createWorkflowTemplateFileBackend(directory));
  const first = await repository.apply({ command: { type: "upsert", template: template({ id: "tpl-a", name: "A" }) } });
  assert.equal(first.ok, true);
  await repository.apply({ command: { type: "upsert", template: template({ id: "tpl-b", name: "B" }) } });
  const stale = await repository.apply({
    expectedRevision: first.revision,
    command: { type: "remove", templateId: "tpl-a" },
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.conflict.code, "conflict");
  await repository.apply({ command: { type: "reorder", templateIds: ["tpl-b", "tpl-a"] } });

  const reloaded = new WorkflowTemplateRepository(createWorkflowTemplateFileBackend(directory));
  const state = await reloaded.load();
  assert.deepEqual(state.templates.map((item) => item.id), ["tpl-b", "tpl-a"]);
  assert.equal(state.revision, 3);
});

function holdInitialTemplateRead(backend) {
  const initialRead = Promise.withResolvers();
  let firstRead = true;
  const repository = new WorkflowTemplateRepository({
    ...backend,
    load: () => {
      if (!firstRead) return backend.load();
      firstRead = false;
      return initialRead.promise;
    },
  });
  return { repository, initialRead };
}

// @covers terminal-workflows: Server-owned revisioned template state
test("a slow initial template load cannot let a second revision-zero save overwrite the first", async () => {
  const backend = createMemoryWorkflowTemplateBackend();
  const emptyState = backend.committed();
  const { repository, initialRead } = holdInitialTemplateRead(backend);
  const pendingLoad = repository.load();
  const first = await repository.apply({
    expectedRevision: 0,
    command: { type: "upsert", template: template({ id: "tpl-first", name: "First" }) },
  });
  assert.equal(first.ok, true);
  assert.equal(first.revision, 1);
  initialRead.resolve(emptyState);

  const lateLoad = await pendingLoad;
  const cached = await repository.load();
  const second = await repository.apply({
    expectedRevision: 0,
    command: { type: "upsert", template: template({ id: "tpl-second", name: "Second" }) },
  });
  const stored = backend.committed();
  assert.deepEqual(
    {
      lateReadRevision: lateLoad.revision,
      cachedRevision: cached.revision,
      secondSave: second.ok ? "saved" : second.conflict.code,
      secondSaveRevision: second.ok ? second.revision : second.conflict.currentRevision,
      storedRevision: stored.revision,
      storedTemplates: stored.templates.map((item) => item.name),
    },
    {
      lateReadRevision: 1,
      cachedRevision: 1,
      secondSave: "conflict",
      secondSaveRevision: 1,
      storedRevision: 1,
      storedTemplates: ["First"],
    },
  );
  assert.deepEqual(lateLoad, first.state);
  assert.deepEqual(cached, first.state);
});

// @covers terminal-workflows: Server-owned revisioned template state
test("a save without an expected revision builds on the commit made during a cold template read", async () => {
  const backend = createMemoryWorkflowTemplateBackend();
  const seedRepository = new WorkflowTemplateRepository(backend);
  const existing = await seedRepository.apply({
    command: { type: "upsert", template: template({ id: "tpl-existing", name: "Existing" }) },
  });
  const { repository, initialRead } = holdInitialTemplateRead(backend);
  const pendingLoad = repository.load();
  const first = await repository.apply({
    expectedRevision: existing.revision,
    command: { type: "upsert", template: template({ id: "tpl-first", name: "First" }) },
  });
  assert.equal(first.ok, true);
  assert.equal(first.revision, 2);
  initialRead.resolve(existing.state);
  assert.deepEqual(await pendingLoad, first.state);

  const second = await repository.apply({
    command: { type: "upsert", template: template({ id: "tpl-second", name: "Second" }) },
  });
  assert.equal(second.ok, true);
  assert.equal(second.revision, 3);
  assert.deepEqual(backend.committed(), second.state);
  assert.deepEqual(second.state.templates.map((item) => item.name), ["Existing", "First", "Second"]);
});

test("a failed cold template read can be retried", async () => {
  const backend = createMemoryWorkflowTemplateBackend();
  const { repository, initialRead } = holdInitialTemplateRead(backend);
  const error = new Error("backend load failed");
  const rejected = assert.rejects(repository.load(), (reason) => reason === error);
  initialRead.reject(error);
  await rejected;
  assert.equal((await repository.load()).revision, 0);
});

test("a failed cold template read preserves a revision committed while it was pending", async () => {
  const backend = createMemoryWorkflowTemplateBackend();
  const { repository, initialRead } = holdInitialTemplateRead(backend);
  const error = new Error("backend load failed");
  const rejected = assert.rejects(repository.load(), (reason) => reason === error);
  const first = await repository.apply({
    expectedRevision: 0,
    command: { type: "upsert", template: template({ id: "tpl-first", name: "First" }) },
  });
  assert.equal(first.ok, true);
  initialRead.reject(error);
  await rejected;
  assert.deepEqual(await repository.load(), first.state);
  assert.deepEqual(backend.committed(), first.state);
});

test("an empty category persists, and a command without categories keeps the stored list", async () => {
  const backend = createMemoryWorkflowTemplateBackend();
  const repository = new WorkflowTemplateRepository(backend);
  await repository.apply({ command: { type: "replace", templates: [template()], categories: ["Shipping", "Empty"] } });
  await repository.apply({ command: { type: "reorder", templateIds: ["tpl-standard"] } });
  const reloaded = new WorkflowTemplateRepository(backend);
  assert.deepEqual((await reloaded.load()).categories, ["Shipping", "Empty"]);
});

// @covers terminal-workflows: Template categories over MCP are set by name
test("a template that would add a category beyond the bound is refused, never stripped of it", async () => {
  const repository = new WorkflowTemplateRepository(createMemoryWorkflowTemplateBackend());
  const full = Array.from({ length: WORKFLOW_LIMITS.maxCategories }, (_, index) => `Category ${index}`);
  await repository.apply({ command: { type: "replace", templates: [], categories: full.slice(0, -1) } });
  // The 64th category is added by name.
  const last = await repository.apply({ command: { type: "upsert", template: template({ id: "tpl-a", category: full.at(-1) }) } });
  assert.equal(last.state.categories.length, WORKFLOW_LIMITS.maxCategories);
  assert.equal(last.state.templates[0].category, full.at(-1));
  // An existing name, matched ignoring case, adds nothing.
  const same = await repository.apply({ command: { type: "upsert", template: template({ id: "tpl-b", category: "category 0" }) } });
  assert.equal(same.state.templates[1].category, "Category 0");
  await assert.rejects(
    repository.apply({ command: { type: "upsert", template: template({ id: "tpl-c", category: "One too many" }) } }),
    code("invalid_workflow"),
  );
  const state = await repository.load();
  assert.deepEqual(state.templates.map((item) => item.id), ["tpl-a", "tpl-b"]);
  assert.equal(state.revision, same.revision);
});

test("a repeated command id returns the first outcome", async () => {
  const repository = new WorkflowTemplateRepository(createMemoryWorkflowTemplateBackend());
  const envelope = { commandId: "cmd-1", command: { type: "upsert", template: template() } };
  const first = await repository.apply(envelope);
  const again = await repository.apply(envelope);
  assert.equal(again.revision, first.revision);
});

// 2.5 and 2.6 step rules, times, resume point

// @covers terminal-workflows: Step status rules
test("several steps may be active, and a step may not start before its dependencies are settled", () => {
  const workflow = workflowOf([["a", "running"], ["b", "not_started"], ["c", "not_started", { after: ["a"] }]]);
  const both = applyStepUpdate(workflow, "b", "running", undefined, 1);
  assert.deepEqual(both.steps.map((item) => item.status), ["running", "running", "not_started"]);
  for (const status of ["running", "needs_input", "done"])
    assert.throws(
      () => applyStepUpdate(workflow, "c", status, undefined, 1),
      (error) => error.code === "step_blocked" && JSON.stringify(error.details.stepIds) === JSON.stringify(["a"]),
    );
  // Skipping, failing, or resetting a waiting step is never blocked.
  for (const status of ["skipped", "failed", "not_started"])
    assert.equal(applyStepUpdate(workflow, "c", status, undefined, 1).steps[2].status, status);
  assert.throws(() => applyStepUpdate(workflow, "zzz", "done", undefined, 1), (error) => error.code === "step_not_found");
  // Any status may move to any status.
  const done = applyStepUpdate(workflow, "a", "done", undefined, 2);
  assert.equal(applyStepUpdate(done, "a", "not_started", undefined, 3).steps[0].status, "not_started");
});

test("a note replaces, an empty note clears, and an update without one keeps it", () => {
  let workflow = workflowOf([["a", "not_started"]]);
  workflow = applyStepUpdate(workflow, "a", "running", "first", 1);
  assert.equal(workflow.steps[0].note, "first");
  workflow = applyStepUpdate(workflow, "a", "needs_input", undefined, 2);
  assert.equal(workflow.steps[0].note, "first");
  workflow = applyStepUpdate(workflow, "a", "running", "", 3);
  assert.equal(workflow.steps[0].note, "");
  assert.throws(() => applyStepUpdate(workflow, "a", "done", "two\nlines", 4), code("invalid_workflow"));
  assert.throws(() => applyStepUpdate(workflow, "a", "done", "x".repeat(201), 4), code("invalid_workflow"));
});

// @covers terminal-workflows: Step times
test("step times follow the table", () => {
  const at = (status, from, extra) => applyStepUpdate(workflowOf([["a", from, extra]]), "a", status, undefined, 100).steps[0];
  for (const active of ["running", "needs_input"]) {
    // Start from not started.
    assert.deepEqual([at(active, "not_started").startedAt, at(active, "not_started").endedAt], [100, null]);
    // Retry of a finished step.
    for (const final of ["done", "failed"]) {
      const retried = at(active, final, { startedAt: 10, endedAt: 20 });
      assert.deepEqual([retried.startedAt, retried.endedAt], [100, null]);
    }
  }
  // Between running and needs_input both times are kept.
  const moved = at("needs_input", "running", { startedAt: 10 });
  assert.deepEqual([moved.startedAt, moved.endedAt], [10, null]);
  // Direct completion sets both.
  const direct = at("done", "not_started");
  assert.deepEqual([direct.startedAt, direct.endedAt], [100, 100]);
  // Finishing a running step keeps its start.
  const finished = at("failed", "running", { startedAt: 10 });
  assert.deepEqual([finished.startedAt, finished.endedAt], [10, 100]);
  // A repeated final status changes no time.
  const repeated = at("done", "done", { startedAt: 10, endedAt: 20 });
  assert.deepEqual([repeated.startedAt, repeated.endedAt], [10, 20]);
  // Reset clears both and the note.
  const reset = at("not_started", "done", { startedAt: 10, endedAt: 20, note: "ok" });
  assert.deepEqual([reset.startedAt, reset.endedAt, reset.note], [null, null, ""]);
});

// @covers terminal-workflows: The resume point
test("the resume point is the active step, else the first step not done", () => {
  assert.equal(resumeStepId(workflowOf([["a", "done"], ["b", "failed"], ["c", "needs_input"]])), "c");
  assert.equal(resumeStepId(workflowOf([["a", "done"], ["b", "failed"], ["c", "not_started"]])), "b");
  assert.equal(resumeStepId(workflowOf([["a", "done"]])), null);
  assert.equal(isUnfinished(workflowOf([["a", "done"]])), false);
  assert.equal(isUnfinished(workflowOf([["a", "done"], ["b", "failed"]])), true);
});

// 2.1 – 2.4 store durability and lifetime

const content = validateWorkflowInput({ name: "Flow", steps: [step("One"), step("Two")] });
const fresh = (name = "Flow") => ({
  ...content,
  id: `wf-${name}`,
  name,
  title: "",
  pullRequestUrl: "",
  templateId: null,
  createdAt: 0,
  steps: content.steps.map((item, index) => ({
    ...item,
    id: `step-${index}`,
    after: index === 0 ? [] : [`step-${index - 1}`],
    status: "not_started",
    note: "",
    startedAt: null,
    endedAt: null,
  })),
});

// @covers terminal-workflows: Workflow records are durable canonical state
test("a change is on disk before it is acknowledged or published", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  const seen = [];
  store.onChange(() => {
    const record = JSON.parse(readFileSync(fileOf(directory, "s1", "wf-Flow"), "utf8"));
    seen.push(record.workflow?.steps[0].status);
  });
  store.create(T("s1"), fresh());
  store.updateStep("wf-Flow", "step-0", "running");
  assert.deepEqual(seen, ["not_started", "running"]);
});

test("a failed write changes nothing and publishes nothing", () => {
  const directory = root();
  let fail = false;
  const fileOps = {
    openSync: (...args) => fs.openSync(...args),
    writeSync: (fd, data) => {
      if (fail) throw new Error("disk full");
      return fs.writeSync(fd, data);
    },
    fsyncSync: (fd) => fs.fsyncSync(fd),
    closeSync: (fd) => fs.closeSync(fd),
    renameSync: (from, to) => fs.renameSync(from, to),
    readFileSync: (path) => fs.readFileSync(path),
    rmSync: (path, options) => fs.rmSync(path, options),
    existsSync: (path) => fs.existsSync(path),
  };
  const store = new WorkflowStore({ directory, fileOps });
  store.create(T("s1"), fresh());
  let published = 0;
  store.onChange(() => (published += 1));
  fail = true;
  assert.throws(() => store.updateStep("wf-Flow", "step-0", "running"), code("write_failed"));
  assert.equal(store.get("wf-Flow").workflow.steps[0].status, "not_started");
  assert.equal(published, 0);
  fail = false;
  const reloaded = new WorkflowStore({ directory });
  reloaded.restore(["s1"]);
  assert.equal(reloaded.get("wf-Flow").workflow.steps[0].status, "not_started");
});

test("a crash at any point of a W1 to W2 replacement never loses both", () => {
  for (let crashAt = 1; ; crashAt += 1) {
    const directory = root();
    new WorkflowStore({ directory }).create(T("s1"), fresh("W1"));
    let calls = 0;
    const crash = (fn) => (...args) => {
      calls += 1;
      if (calls === crashAt) throw new Error("crash");
      return fn(...args);
    };
    const fileOps = {
      openSync: crash((...args) => fs.openSync(...args)),
      writeSync: crash((fd, data) => fs.writeSync(fd, data)),
      fsyncSync: crash((fd) => fs.fsyncSync(fd)),
      closeSync: (fd) => fs.closeSync(fd),
      renameSync: crash((from, to) => fs.renameSync(from, to)),
      readFileSync: crash((path) => fs.readFileSync(path)),
      rmSync: (path, options) => fs.rmSync(path, options),
      existsSync: (path) => fs.existsSync(path),
    };
    const writer = new WorkflowStore({ directory, fileOps });
    writer.restore(["s1"]);
    let crashed = false;
    try {
      writer.create(T("s1"), fresh("W2"), "wf-W1");
    } catch {
      crashed = true;
    }
    const reader = new WorkflowStore({ directory });
    reader.restore(["s1"]);
    const names = reader.openOf(T("s1")).map((view) => view.workflow?.name);
    assert.ok(names.length > 0 && names.every((name) => ["W1", "W2"].includes(name)), `crash at call ${crashAt}`);
    if (!crashed) {
      assert.deepEqual(names, ["W2"]);
      assert.ok(crashAt > 3, "the replacement makes several file calls");
      break;
    }
  }
});

test("only the workflow named to be replaced goes, once the new one is stored", () => {
  let full = false;
  const store = new WorkflowStore({
    directory: root(),
    fileOps: { ...fs, writeSync: (...args) => { if (full) throw new Error("disk full"); return fs.writeSync(...args); } },
  });
  store.create(T("s1"), fresh("W1"));
  store.create(T("s1"), fresh("W2"));
  assert.throws(() => store.create(T("s1"), fresh("W3"), "wf-other"), code("no_workflow"));
  // Another owner's workflow is not one of these.
  store.create(T("s2"), fresh("Theirs"));
  assert.throws(() => store.create(T("s1"), fresh("W3"), "wf-Theirs"), code("no_workflow"));
  full = true;
  assert.throws(() => store.create(T("s1"), fresh("W3"), "wf-W1"), code("write_failed"));
  assert.equal(store.get("wf-W1").state, "attached");
  full = false;
  store.create(T("s1"), fresh("W3"), "wf-W1");
  assert.equal(store.get("wf-W1"), undefined);
  assert.deepEqual(store.openOf(T("s1")).map((view) => view.id), ["wf-W2", "wf-W3"]);
});

// @covers workflow-owners: Workflows are one list with owners
// @covers terminal-workflows: A workflow is a record with one owner
test("an owner has many workflows, and changing one changes no other", () => {
  const store = new WorkflowStore();
  for (let n = 1; n <= 10; n += 1) store.create(T("s1"), fresh(`W${n}`));
  store.create(B("bot1"), fresh("Bot"));
  const before = store.openOf(T("s1"));
  assert.equal(before.length, 10);
  store.updateStep("wf-W3", "step-0", "done");
  store.openOf(T("s1")).forEach((view, index) => {
    if (view.id === "wf-W3") assert.equal(view.workflow.steps[0].status, "done");
    else assert.deepEqual(view, before[index]);
  });
  assert.deepEqual(store.get("wf-Bot").owner, B("bot1"));
  assert.deepEqual(store.get("wf-W3").owner, T("s1"));
  assert.deepEqual(store.openOf(B("bot1")).map((view) => view.id), ["wf-Bot"]);
});

test("a request that names no workflow means the only unfinished one, and several are listed", () => {
  const store = new WorkflowStore();
  assert.throws(() => store.resolve(T("s1")), code("no_workflow"));
  store.create(T("s1"), { ...fresh("A"), steps: fresh().steps.map((item) => ({ ...item, id: `a-${item.id}`, after: item.after.map((id) => `a-${id}`) })) });
  assert.equal(store.resolve(T("s1")).id, "wf-A");
  store.create(T("s1"), fresh("B"));
  assert.throws(() => store.resolve(T("s1")), (error) =>
    error.code === "invalid_workflow" && /wf-A/.test(error.message) && /wf-B/.test(error.message));
  // A step's id says which one is meant.
  assert.equal(store.resolve(T("s1"), { stepId: "a-step-1" }).id, "wf-A");
  assert.throws(() => store.resolve(T("s1"), { stepId: "nowhere" }), code("step_not_found"));
  finish(store, "wf-B");
  assert.equal(store.resolve(T("s1")).id, "wf-A");
  finish(store, "wf-A");
  assert.equal(store.resolve(T("s1")).id, "wf-B", "the newest when all are finished");
  assert.throws(() => store.resolve(T("s2"), { workflowId: "wf-A" }), code("no_workflow"));
});

// @covers workflow-owners: Finished workflows make way for new work
test("a new workflow ends a terminal's finished ones only when none is unfinished", () => {
  const store = new WorkflowStore();
  store.create(T("s1"), fresh("W1"));
  finish(store, "wf-W1");
  store.create(T("s1"), fresh("W2"));
  assert.deepEqual(store.openOf(T("s1")).map((view) => view.id), ["wf-W2"]);
  assert.equal(store.get("wf-W1").workflow.steps[0].status, "done");
  assert.notEqual(store.get("wf-W1").endedAt, null);
  store.create(T("s1"), fresh("W3"));
  finish(store, "wf-W3");
  store.create(T("s1"), fresh("W4"));
  assert.deepEqual(store.openOf(T("s1")).map((view) => view.id), ["wf-W2", "wf-W3", "wf-W4"]);
});

// @covers workflow-owners: The workflow list is bounded
test("an owner has at most 50 unfinished, and the latest 200 ended or finished are kept", () => {
  let now = 1000;
  const store = new WorkflowStore({ now: () => (now += 1) });
  for (const owner of [T("s1"), B("bot1")]) {
    const name = (n) => `${owner.kind}${n}`;
    for (let n = 1; n <= WORKFLOW_LIMITS.maxOpenPerOwner; n += 1) store.create(owner, fresh(name(n)));
    const before = store.list();
    assert.throws(() => store.create(owner, fresh("more")), (error) => error.code === "invalid_workflow" && /50/.test(error.message));
    assert.deepEqual(store.list(), before);
  }
  const bounded = new WorkflowStore({ now: () => (now += 1) });
  bounded.create(T("open"), fresh("open"));
  bounded.create(B("bot1"), fresh("botopen"));
  for (let n = 1; n <= WORKFLOW_LIMITS.maxKept + 1; n += 1) {
    bounded.create(T(`s${n}`), fresh(`t${n}`));
    bounded.endSession(`s${n}`);
    bounded.create(B("bot1"), fresh(`b${n}`));
    finish(bounded, `wf-b${n}`);
  }
  for (const prefix of ["t", "b"]) {
    assert.equal(bounded.get(`wf-${prefix}1`), undefined);
    assert.ok(bounded.get(`wf-${prefix}2`));
    assert.ok(bounded.get(`wf-${prefix}${WORKFLOW_LIMITS.maxKept + 1}`));
  }
  assert.ok(bounded.get("wf-open") && bounded.get("wf-botopen"));
});

// @covers workflow-owners: A workflow can name its pull request
test("a pull request address is http or https, bounded, and a refused one changes nothing", () => {
  const store = new WorkflowStore();
  store.create(T("s1"), fresh());
  const set = (pullRequestUrl) => store.change("wf-Flow", (workflow) => editWorkflow(workflow, { pullRequestUrl }));
  const url = "https://git.example.test/team/app/pulls/1377";
  assert.equal(set(url).workflow.pullRequestUrl, url);
  for (const bad of ["javascript:alert(1)", "file:///etc/passwd", "not a url", "https://user:pw@git.example.test/1", `https://x.test/${"a".repeat(2048)}`, 7])
    assert.throws(() => set(bad), code("invalid_workflow"));
  assert.equal(store.get("wf-Flow").workflow.pullRequestUrl, url);
  assert.equal(set("").workflow.pullRequestUrl, "");
});

// @covers bot-workflows: Changing a workflow's steps keeps what is known
test("new steps keep the status, notes and times of those given by id", () => {
  let now = 10;
  const store = new WorkflowStore({ now: () => (now += 1) });
  store.create(T("s1"), fresh());
  store.updateStep("wf-Flow", "step-0", "done", "seen");
  store.updateStep("wf-Flow", "step-1", "running");
  const before = store.get("wf-Flow").workflow;
  const after = store.change("wf-Flow", (workflow) =>
    editWorkflow(workflow, { steps: [{ id: "step-0" }, { id: "step-1", title: "Fix" }, { title: "Docs" }] })).workflow;
  assert.equal(after.id, before.id);
  assert.deepEqual(after.steps[0], before.steps[0]);
  assert.deepEqual(after.steps[1], { ...before.steps[1], title: "Fix" });
  assert.deepEqual([after.steps[2].title, after.steps[2].status, after.steps[2].after], ["Docs", "not_started", ["step-1"]]);
});

// @covers bot-workflows: Deleting a bot deletes its workflows
test("a deleted bot's workflows go, and nobody else's", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(B("bot1"), fresh("A"));
  store.create(B("bot1"), fresh("B"));
  store.create(B("bot2"), fresh("C"));
  store.create(T("s1"), fresh("D"));
  store.removeBot("bot1");
  assert.deepEqual(store.list().map((view) => view.id).sort(), ["wf-C", "wf-D"]);
  const again = new WorkflowStore({ directory });
  again.restore(["s1"]);
  assert.deepEqual(again.list().map((view) => view.id).sort(), ["wf-C", "wf-D"]);
});

// @covers terminal-workflows: Workflow records are durable canonical state
test("restore keeps every workflow, ends those of closed sessions, and falls back to .previous", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("running"), fresh("Kept"));
  store.create(T("running"), fresh("Second"));
  store.updateStep("wf-Kept", "step-0", "running");
  store.create(T("closed"), fresh("Gone"));
  store.create(B("bot1"), fresh("Bot"));
  // Corrupt the current copy; the previous one is still valid.
  writeFileSync(fileOf(directory, "running", "wf-Kept"), "{not json");

  const restored = new WorkflowStore({ directory });
  restored.restore(["running"]);
  assert.deepEqual(restored.openOf(T("running")).map((view) => view.id).sort(), ["wf-Kept", "wf-Second"]);
  assert.equal(restored.get("wf-Kept").workflow.steps[0].status, "not_started");
  assert.notEqual(restored.get("wf-Gone").endedAt, null);
  assert.deepEqual(restored.openOf(T("closed")), []);
  assert.equal(restored.get("wf-Bot").endedAt, null);
  assert.ok(readdirSync(join(directory, "owners", `t-${b64("running")}`)).some((name) => name.includes(".corrupt-")), "the corrupt copy is kept aside");
});

test("a workflow whose copies are both corrupt stays unrestorable across restarts until removed", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("s1"), fresh("Good"));
  store.create(T("s1"), fresh("Bad"));
  store.updateStep("wf-Bad", "step-0", "done");
  const bad = fileOf(directory, "s1", "wf-Bad");
  writeFileSync(bad, "{");
  writeFileSync(`${bad}.previous`, "{");
  for (let restart = 0; restart < 2; restart += 1) {
    const restored = new WorkflowStore({ directory });
    restored.restore(["s1"]);
    assert.equal(restored.get("wf-Good").state, "attached");
    const view = restored.get("wf-Bad");
    assert.deepEqual([view.sessionId, view.state, view.endedAt], ["s1", "unrestorable", null]);
    assert.throws(() => restored.resolve(T("s1"), { workflowId: "wf-Bad" }), code("no_workflow"));
    assert.throws(() => restored.updateStep("wf-Bad", "step-0", "done"), code("no_workflow"));
    // It stops nothing else.
    assert.equal(restored.resolve(T("s1")).id, "wf-Good");
  }
  const restored = new WorkflowStore({ directory });
  restored.restore(["s1"]);
  restored.remove("wf-Bad");
  const again = new WorkflowStore({ directory });
  again.restore(["s1"]);
  assert.equal(again.get("wf-Bad"), undefined);
  assert.ok(again.get("wf-Good"));
});

// @covers terminal-workflows: Workflow records are durable canonical state
test("a file from when a terminal had one workflow is taken over once, whether or not it still runs", () => {
  const directory = root();
  const old = (sessionId, name) => writeFileSync(
    join(directory, workflowFileName(sessionId)),
    JSON.stringify({ schemaVersion: 2, sessionId, workflow: { ...fresh(name), createdAt: 5 } }),
  );
  old("running", "Open");
  old("closed", "Old");
  for (let start = 0; start < 2; start += 1) {
    const store = new WorkflowStore({ directory });
    store.restore(["running"]);
    assert.equal(store.get("wf-Open").endedAt, null);
    assert.equal(store.get("wf-Open").workflow.name, "Open");
    assert.notEqual(store.get("wf-Old").endedAt, null);
    assert.deepEqual(readdirSync(directory), ["owners"]);
  }
});

// @covers terminal-workflows: A terminal's workflow is open while its session is
// @covers workflow-owners: An ended workflow stays readable
test("a held session's workflow stays open over shutdown; the end of the session ends it and keeps it", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("held"), fresh());
  store.updateStep("wf-Flow", "step-0", "done", "seen");
  // Shutdown with the holder: nothing is ended.
  const afterRestart = new WorkflowStore({ directory });
  afterRestart.restore(["held"]);
  assert.equal(afterRestart.get("wf-Flow").endedAt, null);
  const changes = [];
  afterRestart.onChange((change) => changes.push(change.state));
  afterRestart.endSession("held");
  assert.deepEqual(changes, ["none"]);
  assert.deepEqual(afterRestart.openOf(T("held")), []);
  // It can still be put right, by its id.
  afterRestart.updateStep("wf-Flow", "step-1", "skipped");
  assert.deepEqual(changes, ["none", "none"]);
  const later = new WorkflowStore({ directory });
  later.restore(["held"]);
  const view = later.get("wf-Flow");
  assert.notEqual(view.endedAt, null);
  assert.deepEqual(view.workflow.steps.map((item) => [item.status, item.note]), [["done", "seen"], ["skipped", ""]]);
  later.remove("wf-Flow");
  assert.equal(later.get("wf-Flow"), undefined);
});

// 3.1 launch text

// @covers terminal-workflows: Launch text
test("launch and resume text is /goal, the opening prompt, and the fixed instruction, on one line", () => {
  assert.equal(workflowLaunchText("Ship it."), `/goal Ship it. ${WORKFLOW_LAUNCH_INSTRUCTION}`);
  // Among several, the text says which one.
  for (const build of [workflowLaunchText, workflowResumeText])
    assert.match(build("Ship it.", "wf-7"), /work on the one with the id wf-7, and pass it as workflow_id\.$/u);
  assert.equal(workflowLaunchText("One.\r\n\n\tTwo."), `/goal One. Two. ${WORKFLOW_LAUNCH_INSTRUCTION}`);
  // The template editor's preview shows this same text.
  for (const prompt of ["Ship it.", "One.\n\nTwo.", "", "Café — 日本 😀"]) {
    assert.equal(workflowLaunchText(prompt), typedWorkflowGoal(prompt, WORKFLOW_LAUNCH_INSTRUCTION));
    assert.equal(workflowResumeText(prompt), typedWorkflowGoal(prompt, WORKFLOW_RESUME_INSTRUCTION));
  }
  assert.equal(workflowLaunchText("  "), `/goal ${WORKFLOW_LAUNCH_INSTRUCTION}`);
  assert.equal(workflowResumeText(""), `/goal ${WORKFLOW_RESUME_INSTRUCTION}`);
  assert.match(WORKFLOW_RESUME_INSTRUCTION, /resume_step_id/u);
  assert.throws(() => workflowLaunchText("x".repeat(16 * 1024)), code("invalid_workflow"));
  // The bound is on the text as composed: one that fits only once its line
  // breaks are flattened is still refused.
  const spacious = `a${"\n \n".repeat(16 * 1024 / 3)}b`;
  assert.ok(typedWorkflowGoal(spacious, WORKFLOW_LAUNCH_INSTRUCTION).length < 16 * 1024);
  assert.throws(() => workflowLaunchText(spacious), code("invalid_workflow"));
});

// skip-workflow-steps

test("a skipped step is settled: all-skipped and mixed done/skipped workflows are finished", () => {
  assert.equal(isUnfinished(workflowOf([["a", "skipped"], ["b", "skipped"]])), false);
  assert.equal(isUnfinished(workflowOf([["a", "done"], ["b", "skipped"]])), false);
  assert.equal(isUnfinished(workflowOf([["a", "skipped"], ["b", "failed"]])), true);
  assert.equal(resumeStepId(workflowOf([["a", "done"], ["b", "skipped"]])), null);
});

test("the resume point passes over a skipped step, and stays on the active step when an earlier one is restored", () => {
  assert.equal(resumeStepId(workflowOf([["a", "done"], ["b", "skipped"], ["c", "not_started"]])), "c");
  assert.equal(resumeStepId(workflowOf([["a", "done"], ["b", "not_started"], ["c", "running"]])), "c");
});

// @covers terminal-workflows: Step times
test("skipped step times follow the table", () => {
  const at = (status, from, extra) => applyStepUpdate(workflowOf([["a", from, extra]]), "a", status, undefined, 100).steps[0];
  const direct = at("skipped", "not_started");
  assert.deepEqual([direct.startedAt, direct.endedAt], [100, 100]);
  const fromRunning = at("skipped", "running", { startedAt: 10 });
  assert.deepEqual([fromRunning.startedAt, fromRunning.endedAt], [10, 100]);
  const retried = at("running", "skipped", { startedAt: 10, endedAt: 20 });
  assert.deepEqual([retried.startedAt, retried.endedAt], [100, null]);
  const asked = at("needs_input", "skipped", { startedAt: 10, endedAt: 20 });
  assert.deepEqual([asked.startedAt, asked.endedAt], [100, null]);
  const repeated = applyStepUpdate(
    workflowOf([["a", "skipped", { startedAt: 10, endedAt: 20, note: "old" }]]),
    "a",
    "skipped",
    "not a visual change",
    100,
  ).steps[0];
  assert.deepEqual([repeated.startedAt, repeated.endedAt, repeated.note], [10, 20, "not a visual change"]);
  const restored = at("not_started", "skipped", { startedAt: 10, endedAt: 20, note: "Skipped from the panel" });
  assert.deepEqual([restored.startedAt, restored.endedAt, restored.note], [null, null, ""]);
});

test("an expected status applies the update only while the step still holds it", () => {
  const workflow = workflowOf([["a", "running", { startedAt: 10 }]]);
  assert.throws(
    () => applyStepUpdate(workflow, "a", "skipped", "Skipped from the panel", 100, "not_started"),
    (error) => error?.code === "step_changed" && error.details?.status === "running" && error.details?.stepId === "a",
  );
  const applied = applyStepUpdate(workflowOf([["a", "not_started"]]), "a", "skipped", "x", 100, "not_started");
  assert.equal(applied.steps[0].status, "skipped");
});

test("a stale expected status leaves the stored step and its file unchanged", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("s1"), fresh());
  store.updateStep("wf-Flow", "step-0", "running");
  const before = readFileSync(fileOf(directory, "s1", "wf-Flow"), "utf8");
  assert.throws(() => store.updateStep("wf-Flow", "step-0", "skipped", "x", "not_started"), code("step_changed"));
  assert.equal(readFileSync(fileOf(directory, "s1", "wf-Flow"), "utf8"), before);
  assert.equal(store.get("wf-Flow").workflow.steps[0].status, "running");
});

test("a stored skipped step survives a reload", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("s1"), fresh());
  store.updateStep("wf-Flow", "step-1", "skipped", "does not apply");
  const restored = new WorkflowStore({ directory });
  restored.restore(["s1"]);
  const view = restored.get("wf-Flow");
  assert.equal(view.state, "attached");
  assert.equal(view.workflow.steps[1].status, "skipped");
  assert.equal(view.workflow.steps[1].note, "does not apply");
});

test("launch and resume instructions name skipped and every unsettled step", () => {
  assert.match(WORKFLOW_LAUNCH_INSTRUCTION, /set it to skipped with a one-line reason/u);
  assert.match(WORKFLOW_LAUNCH_INSTRUCTION, /Continue until every step is done or skipped\./u);
  assert.match(WORKFLOW_RESUME_INSTRUCTION, /then every other step that is not done or skipped as its after list allows/u);
  assert.match(WORKFLOW_RESUME_INSTRUCTION, /set it to skipped with a one-line reason/u);
});

// workflow titles

// @covers terminal-workflows: A workflow's title names its task
test("a workflow title is one line of at most 120 characters, trimmed, empty for none", () => {
  assert.equal(validateWorkflowTitle("  #35 Login lockout  "), "#35 Login lockout");
  for (const none of [undefined, "", "   "]) assert.equal(validateWorkflowTitle(none), "");
  const emoji = "\u{1F600}".repeat(120);
  assert.equal(validateWorkflowTitle(emoji), emoji);
  for (const bad of [`${emoji}x`, "t".repeat(121), "two\nlines", "bell\u0007", "two\u2028lines", "two\u2029lines", "next\u0085line", "control\u009f", null, 7, {}])
    assert.throws(() => validateWorkflowTitle(bad), code("invalid_workflow"));
});

test("a stored workflow without a title has none, and one whose title is not text is corrupt", () => {
  const reload = (edit) => {
    const directory = root();
    const store = new WorkflowStore({ directory });
    store.create(T("s1"), fresh());
    const path = fileOf(directory, "s1", "wf-Flow");
    const record = JSON.parse(readFileSync(path, "utf8"));
    edit(record.workflow);
    writeFileSync(path, JSON.stringify(record));
    const restored = new WorkflowStore({ directory });
    restored.restore(["s1"]);
    return restored.get("wf-Flow");
  };
  assert.equal(reload((workflow) => { delete workflow.title; }).workflow.title, "");
  assert.equal(reload((workflow) => { workflow.title = "Kept"; }).workflow.title, "Kept");
  for (const title of [null, 7, ["x"]])
    assert.equal(reload((workflow) => { workflow.title = title; }).state, "unrestorable");

  const directory = root();
  const store = new WorkflowStore({ directory });
  store.create(T("s1"), fresh());
  titled(store, "wf-Flow", "First");
  titled(store, "wf-Flow", "Second");
  const path = fileOf(directory, "s1", "wf-Flow");
  const record = JSON.parse(readFileSync(path, "utf8"));
  record.workflow.title = 7;
  writeFileSync(path, JSON.stringify(record));
  const restored = new WorkflowStore({ directory });
  restored.restore(["s1"]);
  assert.equal(restored.get("wf-Flow").workflow.title, "First");
});

test("a title survives restore, changes no step, and setting it again writes nothing", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  const before = store.create(T("s1"), fresh()).workflow;
  let published = 0;
  store.onChange(() => (published += 1));
  const named = titled(store, "wf-Flow", "Ship it");
  assert.deepEqual(named.workflow, { ...before, title: "Ship it" });
  assert.equal(titled(store, "wf-Flow", "Ship it").workflow.title, "Ship it");
  assert.equal(published, 1);
  const restored = new WorkflowStore({ directory });
  restored.restore(["s1"]);
  assert.equal(restored.get("wf-Flow").workflow.title, "Ship it");
  assert.equal(titled(store, "wf-Flow", "").workflow.title, "");
});

test("a title for a replaced, missing, or unrestorable workflow is refused and changes nothing", () => {
  const directory = root();
  const store = new WorkflowStore({ directory });
  assert.throws(() => titled(store, "wf-Flow", "T"), code("no_workflow"));
  store.create(T("s1"), fresh("W1"));
  store.create(T("s1"), fresh(), "wf-W1");
  assert.throws(() => titled(store, "wf-W1", "T"), code("no_workflow"));
  assert.equal(store.get("wf-Flow").workflow.title, "");
  writeFileSync(fileOf(directory, "s1", "wf-Flow"), "{");
  writeFileSync(`${fileOf(directory, "s1", "wf-Flow")}.previous`, "{");
  const broken = new WorkflowStore({ directory });
  broken.restore(["s1"]);
  assert.throws(() => titled(broken, "wf-Flow", "T"), code("no_workflow"));
});

test("a title that cannot be written changes nothing and publishes nothing", () => {
  let full = false;
  const store = new WorkflowStore({
    directory: root(),
    fileOps: { ...fs, writeSync: (...args) => { if (full) throw new Error("disk full"); return fs.writeSync(...args); } },
  });
  store.create(T("s1"), fresh());
  let published = 0;
  store.onChange(() => (published += 1));
  full = true;
  assert.throws(() => titled(store, "wf-Flow", "T"), code("write_failed"));
  assert.equal(store.get("wf-Flow").workflow.title, "");
  assert.equal(published, 0);
});
