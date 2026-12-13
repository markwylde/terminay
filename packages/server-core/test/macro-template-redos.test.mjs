import test from "node:test";
import assert from "node:assert/strict";
import { Worker } from "node:worker_threads";
import { normalizeMacro, renderMacroTemplate } from "../dist/macroService/index.js";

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
test("placeholders and empty braces render as before", () => {
  const values = { Name: "Ada", Delay: 3 };
  assert.equal(renderMacroTemplate("{{ Name }}/{Name}/{  Delay }", values), "Ada/Ada/3");
  assert.equal(renderMacroTemplate("{}/{{}}/{ }/{{ }}", values), "{}/{{}}//");
  assert.equal(renderMacroTemplate("{{ Name }", values), "{Ada");
  assert.deepEqual(
    normalizeMacro({ id: "m", name: "m", steps: [{ id: "s", type: "type", content: "{{ Name }} {Delay} {} { }" }] }).fields.map((field) => field.name),
    ["Name", "Delay"],
  );
});
