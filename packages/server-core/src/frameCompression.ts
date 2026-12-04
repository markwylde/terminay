import { constants, deflateRawSync } from 'node:zlib';
import {
	COMPRESSED_FRAME_HEADER_BYTES,
	COMPRESSED_FRAME_MIN_BYTES,
	wrapCompressedFrame,
} from '@terminay/protocol';
import type { OutboundWireEncoder } from './outboundDelivery.js';

/**
 * Compress one frame at a time for a client that can inflate (ADR-0168).
 *
 * Each frame is compressed on its own: the delivery pump drops and replaces
 * frames, so no frame may depend on another. A frame is sent as it is when it
 * is small or does not shrink.
 */
export function createDeflateFrameEncoder(
	options: Readonly<{ minBytes?: number; level?: number }> = {},
): OutboundWireEncoder {
	const minBytes = options.minBytes ?? COMPRESSED_FRAME_MIN_BYTES;
	const level = options.level ?? constants.Z_DEFAULT_COMPRESSION;
	return (frame) => {
		if (frame.byteLength < minBytes) return frame;
		const deflated = deflateRawSync(frame, { level });
		if (deflated.byteLength + COMPRESSED_FRAME_HEADER_BYTES >= frame.byteLength)
			return frame;
		return wrapCompressedFrame(
			frame.byteLength,
			new Uint8Array(deflated.buffer, deflated.byteOffset, deflated.byteLength),
		);
	};
}
