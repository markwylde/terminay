import {
	compressedFrameOriginalLength,
	compressedFramePayload,
	isCompressedFrame,
} from '@terminay/protocol';

type DecompressionStreamConstructor = new (
	format: 'deflate-raw',
) => TransformStream<Uint8Array, Uint8Array>;

function decompressionStream(): DecompressionStreamConstructor | undefined {
	const candidate = (
		globalThis as typeof globalThis & {
			DecompressionStream?: DecompressionStreamConstructor;
		}
	).DecompressionStream;
	if (typeof candidate !== 'function') return undefined;
	try {
		// Older engines have the constructor but not raw DEFLATE.
		new candidate('deflate-raw');
		return candidate;
	} catch {
		return undefined;
	}
}

/** True when this runtime can inflate compressed frames (ADR-0168). */
export function canInflateFrames(): boolean {
	return decompressionStream() !== undefined;
}

/**
 * Inflate a compressed frame to the exact frame the server encoded. A plain
 * frame is returned as it is.
 *
 * Inflation stops as soon as the output passes the declared length or
 * `maxFrameBytes`, so a hostile frame cannot make the client allocate more
 * than one maximum frame.
 */
export async function inflateFrame(
	bytes: Uint8Array,
	maxFrameBytes: number,
): Promise<Uint8Array> {
	if (!isCompressedFrame(bytes)) return bytes;
	const declared = compressedFrameOriginalLength(bytes);
	if (declared > maxFrameBytes)
		throw new RangeError('compressed frame declares more than the frame limit');
	const Stream = decompressionStream();
	if (Stream === undefined)
		throw new TypeError('compressed frame received without inflate support');
	const output = new Uint8Array(declared);
	let written = 0;
	const inflater = new Stream('deflate-raw');
	const writer = inflater.writable.getWriter();
	// A write rejects only when the reader below gave up; that error is the
	// one reported.
	void writer
		.write(compressedFramePayload(bytes))
		.then(() => writer.close())
		.catch(() => undefined);
	const reader = inflater.readable.getReader();
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) break;
			if (written + value.byteLength > declared)
				throw new RangeError('compressed frame inflates past its declared length');
			output.set(value, written);
			written += value.byteLength;
		}
	} catch (error) {
		void reader.cancel().catch(() => undefined);
		throw error;
	}
	if (written !== declared)
		throw new RangeError('compressed frame inflates short of its declared length');
	return output;
}
