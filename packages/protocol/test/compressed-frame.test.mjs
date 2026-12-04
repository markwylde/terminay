import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync, inflateRawSync } from "node:zlib";
import {
	COMPRESSED_FRAME_HEADER_BYTES,
	compressedFrameOriginalLength,
	compressedFramePayload,
	decodeFrame,
	encodeFrame,
	isChannelFragment,
	isCompressedFrame,
	wrapCompressedFrame,
} from "../dist/index.js";

test("a compressed frame declares its original length and round-trips to the identical frame", () => {
	const frame = encodeFrame(
		{ type: "query", queryId: "q-1", operation: "files.tasks", payload: { text: "\u001b[2K\u001b[1G".repeat(400) } },
	);
	const wrapped = wrapCompressedFrame(frame.byteLength, deflateRawSync(frame));
	assert.equal(isCompressedFrame(wrapped), true);
	assert.equal(compressedFrameOriginalLength(wrapped), frame.byteLength);
	assert.ok(wrapped.byteLength < frame.byteLength / 4);
	const inflated = new Uint8Array(inflateRawSync(compressedFramePayload(wrapped)));
	assert.deepEqual(inflated, frame);
	assert.equal(decodeFrame(inflated).envelope.queryId, "q-1");
});

test("a plain frame or a channel fragment is never mistaken for a compressed frame", () => {
	const frame = encodeFrame({ type: "query", queryId: "q-2", operation: "files.tasks", payload: {} });
	assert.equal(isCompressedFrame(frame), false);
	const wrapped = wrapCompressedFrame(10, new Uint8Array([1, 2, 3]));
	assert.equal(isChannelFragment(wrapped), false);
	assert.equal(isCompressedFrame(wrapped.subarray(0, COMPRESSED_FRAME_HEADER_BYTES - 1)), false);
});

test("a compressed frame refuses an impossible original length", () => {
	assert.throws(() => wrapCompressedFrame(-1, new Uint8Array()), RangeError);
	assert.throws(() => wrapCompressedFrame(2 ** 32, new Uint8Array()), RangeError);
});
