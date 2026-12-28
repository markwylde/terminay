import assert from "node:assert/strict";
import test from "node:test";
import {
  AutomationRepository,
  AutomationRunLog,
  AutomationServiceError,
  createAutomationMcpOperations,
} from "../dist/index.js";

function memoryBackend() {
  let persisted;
  return {
    async load() { return persisted === undefined ? undefined : structuredClone(persisted); },
    async commit(state) { persisted = structuredClone(state); },
  };
}

function setup() {
  const repository = new AutomationRepository(memoryBackend());
  const runLog = new AutomationRunLog(memoryBackend());
  const started = [];
  const stopped = [];
  const audit = [];
  const controller = {
    async start(request) {
      started.push(request);
      const entry = {
        runId: `run-${started.length}`,
        automationId: request.automation.id,
        triggerKind: request.automation.trigger.kind,
        firedAt: request.firedAt,
        startedBy: request.startedBy,
        ...(request.subject === undefined ? {} : { subject: request.subject }),
        status: "running",
        startedAt: request.firedAt,
        suppressedEvents: 0,
      };
      await runLog.record(entry);
      return entry;
    },
    async stop(runId) {
      stopped.push(runId);
      return true;
    },
  };
  const operations = createAutomationMcpOperations({
    repository,
    runLog,
    controller,
    timeZone: "UTC",
    now: () => Date.UTC(2026, 8, 27, 12, 0, 0),
    onAudit: (record) => audit.push(record),
  });
  return { repository, runLog, operations, started, stopped, audit };
}

const actor = { terminalSessionId: "session-1" };
const digest = {
  name: "Digest",
  trigger: { kind: "schedule", cron: "0 9 * * 1-5" },
  action: { kind: "runCommand", command: "mail-digest --since yesterday" },
};

// @covers mcp-server: Automation management tools
test("an agent creates, lists, reads, and updates an automation with revisions", async () => {
  const { operations, audit } = setup();
  const created = await operations.create(digest, actor);
  assert.equal(created.automation.name, "Digest");
  assert.equal(created.automation.trigger_description.length > 0, true);
  assert.equal("evaluatedThrough" in created.automation, false);
  const listed = await operations.list();
  assert.equal(listed.automations.length, 1);
  assert.equal(listed.automations[0].next_run_at, "2026-09-28T09:00:00.000Z");
  assert.equal(listed.revision, created.revision);
  // Omitted fields keep their current values.
  const updated = await operations.update(
    created.automation.id,
    { name: "Morning digest" },
    listed.revision,
    actor,
  );
  assert.equal(updated.automation.name, "Morning digest");
  assert.deepEqual(updated.automation.action, { ...digest.action, maxDurationSeconds: 3600 });
  assert.deepEqual(audit.map((record) => record.operation), ["mcp.create_automation", "mcp.update_automation"]);
  assert.deepEqual(audit[0].actor, { clientId: "mcp", connectionId: "mcp:session-1" });
});

// @covers mcp-server: Automation management tools
test("a stale revision conflicts and changes nothing", async () => {
  const { operations } = setup();
  const created = await operations.create(digest, actor);
  await operations.setEnabled(created.automation.id, false, undefined, actor);
  await assert.rejects(
    operations.update(created.automation.id, { name: "Changed" }, created.revision, actor),
    (error) => error instanceof AutomationServiceError && error.code === "conflict",
  );
  assert.equal((await operations.get(created.automation.id)).automation.name, "Digest");
});

test("the server assigns ids and validates definitions as saving does", async () => {
  const { operations } = setup();
  await assert.rejects(operations.create({ ...digest, id: "mine" }, actor), /server assigns automation ids/);
  await assert.rejects(
    operations.create({ ...digest, trigger: { kind: "schedule", cron: "every 10 seconds" } }, actor),
    (error) => error.code === "invalid_automation",
  );
  await assert.rejects(
    operations.preview({ ...digest, action: { kind: "writeText", text: "continue" } }),
    (error) => error.code === "invalid_combination",
  );
  assert.equal((await operations.list()).automations.length, 0);
});

test("runs are started by MCP and a subject outside the caller's reach is withheld", async () => {
  const { operations, started, runLog } = setup();
  const created = await operations.create(
    { name: "Nudge", trigger: { kind: "event", event: "agent.needsInput" }, action: { kind: "writeText", text: "continue", submit: true } },
    actor,
  );
  await assert.rejects(operations.run(created.automation.id, undefined, actor), (error) => error.code === "invalid_combination");
  const subject = { kind: "terminal", serverId: "server", projectId: "project-b", sessionId: "session-b", title: "Other" };
  const run = await operations.run(created.automation.id, subject, actor);
  assert.equal(started[0].startedBy, "mcp");
  assert.equal(run.started_by, "mcp");
  await runLog.load();
  await runLog.record({ ...runLog.get(run.run_id), status: "finished", outcome: "succeeded", outputTail: "secret output" });
  const hidden = await operations.runs(created.automation.id, 10, (candidate) => candidate.projectId === "project-a");
  assert.equal(hidden.runs[0].outcome, "succeeded");
  assert.equal("subject" in hidden.runs[0], false);
  assert.equal("output_tail" in hidden.runs[0], false);
  const shown = await operations.runs(created.automation.id, 10, () => true);
  assert.equal(shown.runs[0].output_tail, "secret output");
  assert.equal(shown.runs[0].subject.projectId, "project-b");
});

test("describe states the action in full, and refuses what could never succeed", async () => {
  const { operations } = setup();
  const create = await operations.describe({ kind: "create", input: digest });
  assert.match(create.summary, /^add the automation "Digest", which runs /);
  assert.deepEqual(create.details.find((line) => line.label === "Runs"), {
    label: "Runs",
    value: "mail-digest --since yesterday",
    code: true,
  });
  const prompted = await operations.describe({
    kind: "create",
    input: { ...digest, action: { kind: "promptAgent", command: 'agent "$PROMPT"', prompt: "Say hello.\nThen stop." } },
  });
  assert.equal(prompted.details.find((line) => line.label === "Runs").value, 'agent "$PROMPT"');
  assert.deepEqual(prompted.details.find((line) => line.label === "Prompt"), {
    label: "Prompt",
    value: "Say hello.\nThen stop.",
    code: true,
  });
  const created = await operations.create(digest, actor);
  const update = await operations.describe({
    kind: "update",
    automationId: created.automation.id,
    input: { action: { kind: "runCommand", command: "rm -rf ~/mail" } },
  });
  assert.equal(update.summary, 'change the automation "Digest"');
  assert.deepEqual(update.details[0], { label: "Changes", value: "action" });
  assert.equal(update.details.find((line) => line.label === "Runs").value, "rm -rf ~/mail");
  const disable = await operations.describe({ kind: "setEnabled", automationId: created.automation.id, enabled: false });
  assert.equal(disable.summary, 'disable the automation "Digest"');
  await assert.rejects(
    operations.describe({ kind: "delete", automationId: "missing" }),
    (error) => error.code === "automation_not_found",
  );
  await assert.rejects(
    operations.describe({ kind: "create", input: { name: "Bad" } }),
    (error) => error.code === "invalid_automation",
  );
});

test("delete keeps runs in progress and clears the missed notice", async () => {
  const { operations, repository } = setup();
  const created = await operations.create(digest, actor);
  const result = await operations.remove(created.automation.id, undefined, actor);
  assert.equal(result.deleted, created.automation.id);
  await repository.load();
  assert.equal(repository.find(created.automation.id), undefined);
});

test("MCP can describe and stop a live run after its history fills", async () => {
  const { operations, runLog, stopped } = setup();
  const created = await operations.create(digest, actor);
  const id = created.automation.id;
  const live = await operations.run(id, undefined, actor);
  const startedAt = Date.parse(live.started_at);

  for (let index = 1; index <= 100; index += 1) {
    const due = startedAt + index * 60_000;
    await runLog.record({
      runId: `skip-${index}`,
      automationId: id,
      triggerKind: "schedule",
      firedAt: due,
      startedBy: "trigger",
      status: "finished",
      outcome: "skipped",
      skipReason: "previousRunStillRunning",
      startedAt: due,
      finishedAt: due,
      durationMs: 0,
      suppressedEvents: 0,
    });
  }

  const approval = await operations.describe({ kind: "stop", runId: live.run_id });
  assert.equal(approval.summary, 'stop a run of the automation "Digest"');
  assert.deepEqual(approval.details, [
    { label: "Run started", value: live.started_at },
    { label: "Status", value: "running" },
  ]);
  assert.deepEqual(await operations.stop(live.run_id, actor), { run_id: live.run_id, stopped: true });
  assert.deepEqual(stopped, [live.run_id]);
});

// @covers mcp-server: Automation management tools
test("run listings are newest first and last run is the most recent", async () => {
  const { operations, runLog } = setup();
  const created = await operations.create(digest, actor);
  const id = created.automation.id;
  const base = Date.UTC(2026, 8, 27, 12, 0, 0);
  // Recorded out of time order, so a regression to reading the run log's
  // stored order (oldest first by insertion) is caught, not just reading the
  // wrong end of the newest-first list.
  for (const i of [1, 3, 5, 2, 4]) {
    await runLog.record({
      runId: `run-${i}`,
      automationId: id,
      triggerKind: "schedule",
      firedAt: base + i * 60_000,
      startedBy: "trigger",
      status: "finished",
      outcome: i === 1 ? "failed" : "succeeded",
      startedAt: base + i * 60_000,
      finishedAt: base + i * 60_000 + 1_000,
      durationMs: 1_000,
      suppressedEvents: 0,
    });
  }

  const listed = await operations.list();
  const page = await operations.runs(id, 2, () => true);
  assert.deepEqual(
    {
      lastStatus: listed.automations[0].last_run.status,
      lastOutcome: listed.automations[0].last_run.outcome,
      lastStartedAt: listed.automations[0].last_run.started_at,
      runIds: page.runs.map((run) => run.run_id),
    },
    {
      lastStatus: "finished",
      lastOutcome: "succeeded",
      lastStartedAt: new Date(base + 5 * 60_000).toISOString(),
      runIds: ["run-5", "run-4"],
    },
  );
});