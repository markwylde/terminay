import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PROTOCOL_LIMITS, QUERY_RESULT_BODY_CAPABILITY, decodeCanonicalJson, encodeCanonicalJson,
  encodeFrame, decodeFrame, validateEnvelope,
} from "../dist/index.js";

const largeResult = () => ({
  items: Array.from({ length: 2500 }, (_, index) => ({ index, title: `Pull request ${index} — “ünïcödé” 🚀`, labels: ["bug", "ready"] })),
});

test("the capability names the client opt-in", () => {
  assert.equal(QUERY_RESULT_BODY_CAPABILITY, "query.result-body");
});

test("a JSON result too large for the header round-trips through the body", () => {
  const result = largeResult();
  const body = encodeCanonicalJson(result);
  assert.ok(body.byteLength > DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes, "fixture must exceed the header limit");
  assert.ok(body.byteLength > 190 * 1024);
  assert.throws(() => encodeFrame({ type: "query_result", queryId: "too-big", ok: true, result }), /header exceeds limit/);
  const envelope = { type: "query_result", queryId: "spilled", ok: true, resultInBody: true, bodyLength: body.byteLength };
  const decoded = decodeFrame(encodeFrame(envelope, body));
  assert.equal(decoded.envelope.resultInBody, true);
  assert.equal("result" in decoded.envelope, false);
  assert.deepEqual(decodeCanonicalJson(decoded.body), result);
});

test("the frame layer binds bodyLength for body-carried results", () => {
  const body = encodeCanonicalJson({ ok: 1 });
  assert.throws(
    () => encodeFrame({ type: "query_result", queryId: "q", ok: true, resultInBody: true, bodyLength: body.byteLength + 1 }, body),
    /body length mismatch/,
  );
});

// @covers server-runtime-and-protocol: Body-carried query results are validated on both ends
test("resultInBody is accepted only in its one valid shape", () => {
  const valid = { type: "query_result", queryId: "q", ok: true, resultInBody: true, bodyLength: 4 };
  assert.doesNotThrow(() => validateEnvelope(valid));
  assert.throws(() => validateEnvelope({ ...valid, resultInBody: false }), /resultInBody/);
  assert.throws(() => validateEnvelope({ ...valid, ok: false, error: { code: "internal", message: "no" } }), /resultInBody/);
  const { bodyLength: _omit, ...noLength } = valid;
  assert.throws(() => validateEnvelope(noLength), /bodyLength/);
  assert.throws(() => validateEnvelope({ ...valid, result: {} }), /also carries result/);
});

// @covers server-runtime-and-protocol: Large JSON command results travel in the frame body
test("command result bodies must be declared, successful and exclusive of inline results", () => {
  const body = encodeCanonicalJson({ result: true });
  const inline = { type: "command_result", commandId: "c", correlationId: "corr", ok: true, revision: 1 };
  const declared = { ...inline, resultInBody: true, bodyLength: body.byteLength };
  const frame = encodeFrame(declared, body);
  assert.deepEqual(decodeFrame(frame).envelope, declared);
  const truncated = frame.slice(0, -1);
  new DataView(truncated.buffer).setUint32(10, body.byteLength - 1, false);
  assert.throws(() => decodeFrame(truncated), /length mismatch/);
  assert.throws(() => encodeFrame(inline, body), /undeclared/);
  assert.throws(() => encodeFrame({ ...declared, resultInBody: false }, body), /invalid resultInBody/);
  assert.throws(() => encodeFrame({ ...inline, bodyLength: body.byteLength }, body), /requires resultInBody/);
  assert.throws(() => encodeFrame({ ...declared, bodyLength: body.byteLength + 1 }, body), /length mismatch/);
  assert.throws(() => encodeFrame({ ...declared, result: {} }, body), /also carries result/);
  assert.throws(() => encodeFrame({ ...declared, ok: false, error: { code: "internal", message: "failed" } }, body), /failed result has resultInBody/);
});
