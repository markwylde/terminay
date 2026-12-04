/**
 * A protocol frame carried compressed (ADR-0168).
 *
 * `TRMZ`, a big-endian u32 holding the original frame's length, then the raw
 * DEFLATE encoding of exactly that one frame. Every compressed frame stands
 * alone: the delivery pump drops and replaces frames, so none may depend on
 * another. Only the server compresses, and only for a client that advertised
 * {@link DEFLATE_FRAMES_CAPABILITY}.
 */

export const COMPRESSED_FRAME_MAGIC = new Uint8Array([0x54, 0x52, 0x4d, 0x5a]); // TRMZ
export const COMPRESSED_FRAME_HEADER_BYTES = 8;
/** Frames below this size are not worth a DEFLATE header. */
export const COMPRESSED_FRAME_MIN_BYTES = 1024;
export const DEFLATE_FRAMES_CAPABILITY = 'connection.deflate-frames';

export function isCompressedFrame(bytes: Uint8Array): boolean {
	if (bytes.byteLength < COMPRESSED_FRAME_HEADER_BYTES) return false;
	for (let index = 0; index < COMPRESSED_FRAME_MAGIC.length; index += 1)
		if (bytes[index] !== COMPRESSED_FRAME_MAGIC[index]) return false;
	return true;
}

/** The original frame length a compressed frame declares. */
export function compressedFrameOriginalLength(bytes: Uint8Array): number {
	if (!isCompressedFrame(bytes)) throw new TypeError('not a compressed frame');
	return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
		4,
		false,
	);
}

/** The raw DEFLATE data of a compressed frame. */
export function compressedFramePayload(bytes: Uint8Array): Uint8Array {
	if (!isCompressedFrame(bytes)) throw new TypeError('not a compressed frame');
	return bytes.subarray(COMPRESSED_FRAME_HEADER_BYTES);
}

/** Wrap DEFLATE data produced from a frame of `originalLength` bytes. */
export function wrapCompressedFrame(
	originalLength: number,
	deflated: Uint8Array,
): Uint8Array {
	if (!Number.isSafeInteger(originalLength) || originalLength < 0 || originalLength > 0xffff_ffff)
		throw new RangeError('invalid original frame length');
	const result = new Uint8Array(COMPRESSED_FRAME_HEADER_BYTES + deflated.byteLength);
	result.set(COMPRESSED_FRAME_MAGIC, 0);
	new DataView(result.buffer).setUint32(4, originalLength, false);
	result.set(deflated, COMPRESSED_FRAME_HEADER_BYTES);
	return result;
}
