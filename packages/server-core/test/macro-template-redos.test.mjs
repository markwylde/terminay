import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { normalizeMacro, renderMacroDuration, renderMacroTemplate } from "../dist/macroService/index.js";

// A backtracking regex blocks the thread it runs on, so an in-thread timing
// check would hang with it. Each adversarial template is handled in a worker
// that is terminated at the deadline, which keeps this file bounded even when
// a regex is exponential.
const DEADLINE_MS = 1_000;
const moduleUrl = new URL("../dist/macroService/index.js", import.meta.url).href;

function runInWorker(operation, template) {
  const worker = new Worker(
    `
      const { parentPort, workerData } = require("node:worker_threads");
      import(workerData.moduleUrl).then((macros) => {
        parentPort.postMessage("ready");
        const started = performance.now();
        let error = null;
        try {
          if (workerData.operation === "render") macros.renderMacroTemplate(workerData.template, { x: "a" });
          else macros.normalizeMacro({ id: "m", name: "m", steps: [{ id: "s", type: "type", content: workerData.template }] });
        } catch (caught) {
          error = String(caught && caught.message);
        }
        parentPort.postMessage({ elapsedMs: performance.now() - started, error });
      });
    `,
    { eval: true, workerData: { moduleUrl, operation, template } },
  );
  return new Promise((resolve, reject) => {
    let timer;
    let settled = false;
    const settle = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      void worker.terminate();
      callback();
    };
    worker.on("error", (error) => settle(() => reject(error)));
    worker.on("exit", (code) => settle(() => reject(new Error(`worker exited with code ${code} before reporting`))));
    worker.on("message", (message) => {
      if (message === "ready") {
        timer = setTimeout(() => settle(() => resolve({ timedOut: true })), DEADLINE_MS);
        return;
      }
      settle(() => resolve({ timedOut: false, ...message }));
    });
  });
}

async function assertBounded(operation, template, expectedError) {
  const result = await runInWorker(operation, template);
  assert.equal(result.timedOut, false, `${operation} did not finish within ${DEADLINE_MS} ms: a template regex backtracks catastrophically`);
  if (expectedError) assert.match(result.error ?? "", expectedError);
  assert.ok(result.elapsedMs < DEADLINE_MS, `took ${result.elapsedMs} ms`);
}

const spaces = " ".repeat(16_000);

for (const quote of ["'", '"']) {
  test(`an unterminated ${quote} literal full of backslashes in an if condition is rejected in linear time`, async () => {
    await assertBounded("render", `<% if (x === ${quote}${"\\".repeat(60)} %>body<% } %>`, /template condition is not allowed on the server/);
  });
}

test("an unclosed tag followed by whitespace renders in linear time", async () => {
  await assertBounded("render", `<%${spaces}`);
  await assertBounded("render", `<%-${spaces}x`);
});

test("an unclosed placeholder followed by whitespace renders and normalises in linear time", async () => {
  await assertBounded("render", `{${spaces}`);
  await assertBounded("render", `{{${spaces}`);
  await assertBounded("normalize", `{${spaces}`);
});

test("a backslash always starts an escape pair in a condition literal", () => {
  assert.throws(() => renderMacroTemplate("<% if (x === 'a\\') { %>yes<% } %>", { x: "a\\" }), /template condition is not allowed on the server/);
  assert.throws(() => renderMacroTemplate('<% if (x === "a\\") { %>yes<% } %>', { x: "a\\" }), /template condition is not allowed on the server/);
  assert.throws(() => renderMacroTemplate("<% if (x === 'a\\\\'b') { %>yes<% } %>", { x: "a\\\\'b" }), /template condition is not allowed on the server/);
});

// @covers macros: Template rendering is a data-only subset
test("escaped quotes, backslashes and newlines in condition literals compare as before", () => {
  assert.equal(renderMacroTemplate("<% if (x === 'it\\'s') { %>yes<% } %>", { x: "it's" }), "yes");
  assert.equal(renderMacroTemplate('<% if (x === "say \\"hi\\"") { %>yes<% } %>', { x: 'say "hi"' }), "yes");
  assert.equal(renderMacroTemplate("<% if (x === 'a\\\\') { %>yes<% } else { %>no<% } %>", { x: "a\\\\" }), "yes");
  assert.equal(renderMacroTemplate("<% if (x === 'a\\\nb') { %>yes<% } else { %>no<% } %>", { x: "a\\\nb" }), "yes");
});

// @covers macros: Eta template syntax for type steps
test("tag whitespace-control and output markers are read as before", () => {
  const values = { name: "Ada", on: true };
  assert.equal(renderMacroTemplate("[<%= name %>]", values), "[Ada]");
  assert.equal(renderMacroTemplate("[<%~ it.name %>]", values), "[Ada]");
  assert.equal(renderMacroTemplate("[<%-= name -%>]", values), "[Ada]");
  assert.equal(renderMacroTemplate("[<%_ =name _%>]", values), "[Ada]");
  assert.equal(renderMacroTemplate("[<%=name%>]", values), "[Ada]");
  assert.equal(renderMacroTemplate("[<%- if (on === true) { -%>y<%_ } else { _%>n<% } %>]", values), "[y]");
  assert.equal(renderMacroTemplate("[<%\n  if (on === false) {\n%>y<%} else {%>n<%}%>]", values), "[n]");
});

// @covers macros: Eta template syntax for type steps
test("double-brace placeholders render and single braces stay literal", () => {
  const values = { Name: "Ada", Delay: 3 };
  assert.equal(renderMacroTemplate("{{ Name }}/{Name}/{  Delay }", values), "Ada/{Name}/{  Delay }");
  assert.equal(renderMacroTemplate("{}/{{}}/{ }/{{ }}", values), "{}/{{}}/{ }/");
  assert.equal(renderMacroTemplate("{{ Name }", values), "{{ Name }");
  assert.deepEqual(
    normalizeMacro({ id: "m", name: "m", steps: [{ id: "s", type: "type", content: "{{ Name }} {Delay} {} { }" }] }).fields.map((field) => field.name),
    ["Name"],
  );
});

// @covers macros: Eta template syntax for type steps
// @covers macros: Field detection from steps
test("single braces typed into a type step stay literal and inserted values are not re-rendered", () => {
  const shellText = "echo ${HOME} | awk '{print $1}'";
  assert.equal(renderMacroTemplate(shellText, {}), shellText);
  assert.equal(
    renderMacroTemplate("run <%= cmd %> now", { cmd: shellText }),
    `run ${shellText} now`,
  );
  // A value shaped like a placeholder or an Eta tag is inserted verbatim,
  // through an Eta interpolation and through a double-brace placeholder.
  assert.equal(renderMacroTemplate("<%= value %>", { value: "{{Name}} <%= x %>" }), "{{Name}} <%= x %>");
  assert.equal(renderMacroTemplate("before {{v}} after", { v: "echo ${HOME} | awk '{print $1}'" }), "before echo ${HOME} | awk '{print $1}' after");
  // Neither an Eta conditional's braces nor shell single braces become inputs.
  assert.deepEqual(
    normalizeMacro({
      id: "m",
      name: "m",
      steps: [
        { id: "s", type: "type", content: shellText },
        { id: "t", type: "type", content: "<% if (Flag === true) { %>y<% } %>" },
      ],
    }).fields.map((field) => field.name),
    [],
  );
});

// @covers macros: Field detection from steps
// @covers macros: Wait step durations in seconds
test("a wait step keeps its single-brace input while a type step does not", () => {
  const macro = normalizeMacro({
    id: "m",
    name: "m",
    steps: [
      { id: "w", type: "wait_time", durationSeconds: "{Delay}" },
      { id: "s", type: "type", content: "{Delay}" },
    ],
  });
  assert.deepEqual(macro.fields.map((field) => field.name), ["Delay"]);
});

// @covers macros: Wait step durations in seconds
test("a wait duration renders a single brace, a double brace and an Eta field", () => {
  assert.equal(renderMacroDuration("{Delay}", { Delay: 2.5 }), "2.5");
  assert.equal(renderMacroDuration("{{Delay}}", { Delay: 2.5 }), "2.5");
  assert.equal(renderMacroDuration("<%= delay %>", { delay: 2.5 }), "2.5");
  assert.equal(renderMacroDuration("3", {}), "3");
  // A single brace touched by another brace is not a placeholder.
  assert.equal(renderMacroDuration("{{a}", { a: 9 }), "{{a}");
});
