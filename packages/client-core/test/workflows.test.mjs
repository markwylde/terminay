import assert from "node:assert/strict";
import test from "node:test";
import { validateSessionWorkflow, WorkflowClient, workflowSerializedSize } from "../dist/index.js";

// Step dependencies on the client (ADR-0128).

const serverId = (n) => `step-${String(n).padStart(36, "0")}`;
const view = (steps, extra = {}) => ({
  sessionId: "s1",
  state: "attached",
  workflow: { id: "wf-1", name: "Flow", openingPrompt: "", templateId: null, createdAt: 0, steps },
  resumeStepId: null,
  unfinished: true,
  ...extra,
});
const step = (id, extra = {}) => ({ id, title: id, prompt: "", icon: "", status: "not_started", note: "", startedAt: null, endedAt: null, ...extra });

test("a step's after and the ready step ids are read", () => {
  const parsed = validateSessionWorkflow(view([step("a", { after: [] }), step("b", { after: [] }), step("c", { after: ["a", "b"] })], { readyStepIds: ["a", "b"] }));
  assert.deepEqual(parsed.workflow.steps.map((item) => item.after), [[], [], ["a", "b"]]);
  assert.deepEqual(parsed.readyStepIds, ["a", "b"]);
});

test("steps without after read as a chain, and after keeps only earlier steps", () => {
  const chain = validateSessionWorkflow(view([step("a"), step("b"), step("c")]));
  assert.deepEqual(chain.workflow.steps.map((item) => item.after), [[], ["a"], ["b"]]);
  assert.deepEqual(chain.readyStepIds, []);
  const odd = validateSessionWorkflow(view([step("a", { after: ["c"] }), step("b", { after: ["a", "zz"] }), step("c", { after: [] })]));
  assert.deepEqual(odd.workflow.steps.map((item) => item.after), [[], ["a"], []]);
});

test("the serialized size counts after as server ids only where it is not the default", () => {
  const steps = [
    { id: serverId(0), title: "A", prompt: "", icon: "", after: [] },
    { id: serverId(1), title: "B", prompt: "", icon: "", after: [serverId(0)] },
    { id: "draft-key", title: "C", prompt: "", icon: "", after: [serverId(0)] },
  ];
  // The server's encoding of the same content, with its 41-character ids.
  const expected = Buffer.byteLength(
    JSON.stringify({
      name: "T",
      openingPrompt: "",
      steps: [
        { title: "A", prompt: "", icon: "" },
        { title: "B", prompt: "", icon: "" },
        { title: "C", prompt: "", icon: "", after: [serverId(0)] },
      ],
    }),
  );
  assert.equal(workflowSerializedSize({ name: "T", openingPrompt: "", steps }), expected);
  // Without dependencies it is the plain encoding.
  assert.equal(
    workflowSerializedSize({ name: "T", openingPrompt: "", steps: [{ title: "A", prompt: "", icon: "" }] }),
    Buffer.byteLength(JSON.stringify({ name: "T", openingPrompt: "", steps: [{ title: "A", prompt: "", icon: "" }] })),
  );
});

test("a workflow's title is read, and one without a title has none", () => {
  assert.equal(validateSessionWorkflow(view([step("a")])).workflow.title, "");
  const titled = view([step("a")]);
  titled.workflow.title = "#35 Login lockout";
  assert.equal(validateSessionWorkflow(titled).workflow.title, "#35 Login lockout");
});

// @covers workflow-owners: Workflows are one list with owners
test("a workflow's owner and end are read, and one from an older server is its terminal's", () => {
  const bot = validateSessionWorkflow(view([step("a")], { id: "wf-1", sessionId: "", owner: { kind: "bot", botId: "b1" }, projectId: "", endedAt: null }));
  assert.deepEqual([bot.id, bot.owner, bot.endedAt], ["wf-1", { kind: "bot", botId: "b1" }, null]);
  const ended = validateSessionWorkflow(view([step("a")], { id: "wf-1", owner: { kind: "terminal", sessionId: "s1" }, projectId: "p1", endedAt: 9 }));
  assert.deepEqual([ended.projectId, ended.endedAt], ["p1", 9]);
  const old = validateSessionWorkflow(view([step("a")]));
  assert.deepEqual([old.id, old.owner, old.endedAt], ["wf-1", { kind: "terminal", sessionId: "s1" }, null]);
  // An address that is not http or https is never shown.
  const unsafe = view([step("a")]);
  unsafe.workflow.pullRequestUrl = "javascript:alert(1)";
  assert.equal(validateSessionWorkflow(unsafe).workflow.pullRequestUrl, "");
});

// @covers bot-workflows: A workflow that cannot be shown says so
test("a workflow that does not exist is undefined, and another failure is not an answer", async () => {
  const failing = (code) => new WorkflowClient({ query: async () => { throw Object.assign(new Error(code), { code }); } });
  assert.equal(await failing("not_found").get("wf-1"), undefined);
  await assert.rejects(failing("unavailable").get("wf-1"));
});
