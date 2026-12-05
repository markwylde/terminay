import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PROTOCOL_LIMITS, encodeCanonicalJson, encodeFrame } from "@terminay/protocol";
import { queryResultHeaderBytes } from "../dist/queryResultSize.js";
import { queryResultHeaderBytes as gitExport } from "../dist/gitService/index.js";

test("git keeps the shared header measure", () => {
  assert.equal(gitExport, queryResultHeaderBytes);
});

test("the measure is the whole query_result header with the longest query id", () => {
  const result = { items: [{ title: "ünïcödé 🚀" }], nextCursor: "c" };
  const exact = encodeCanonicalJson({ type: "query_result", queryId: "g".repeat(128), ok: true, result }).byteLength;
  assert.equal(queryResultHeaderBytes(result), exact);
  const shortId = encodeCanonicalJson({ type: "query_result", queryId: "q", ok: true, result }).byteLength;
  assert.ok(queryResultHeaderBytes(result) > shortId, "an upper bound on any real header");
});

test("a result the measure accepts always fits a real frame header", () => {
  const limit = DEFAULT_PROTOCOL_LIMITS.maxHeaderBytes;
  let size = 1;
  let result = { text: "x" };
  while (queryResultHeaderBytes({ text: "x".repeat(size * 2) }) <= limit) size *= 2;
  let lo = size, hi = size * 2;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (queryResultHeaderBytes({ text: "x".repeat(mid) }) <= limit) lo = mid; else hi = mid;
  }
  result = { text: "x".repeat(lo) };
  assert.ok(queryResultHeaderBytes(result) <= limit);
  assert.doesNotThrow(() => encodeFrame({ type: "query_result", queryId: "g".repeat(128), ok: true, result }));
  assert.throws(() => encodeFrame({ type: "query_result", queryId: "g".repeat(128), ok: true, result: { text: "x".repeat(lo + 1) } }), /header exceeds limit/);
});
