import { closeSync, openSync, readSync } from 'node:fs';

/** What a cast's events say about the recording, for a sidecar that trails
 * the cast (ADR-0210): restart recovery takes these from the cast. */
export interface CastSummary {
	readonly bytes: number;
	readonly eventCount: number;
	readonly capturedInput: boolean;
	readonly finalCols: number | null;
	readonly finalRows: number | null;
}

const EVENT_CODE = /^\[\s*[-0-9.eE+]+\s*,\s*"([oirmx])"/;
const READ_BYTES = 256 * 1024;

/** Read a cast once, in bounded chunks, and summarise its complete events.
 * The header line and any partial or malformed line are skipped. */
export function summarizeCastSync(castPath: string): CastSummary {
	const descriptor = openSync(castPath, 'r');
	let bytes = 0;
	let eventCount = 0;
	let capturedInput = false;
	let finalCols: number | null = null;
	let finalRows: number | null = null;
	let pending = Buffer.alloc(0);
	let header = true;
	const consume = (line: string): void => {
		if (header) {
			header = false;
			return;
		}
		const match = EVENT_CODE.exec(line);
		if (match === null) return;
		eventCount += 1;
		if (match[1] === 'i') capturedInput = true;
		if (match[1] === 'r') {
			try {
				const value: unknown = JSON.parse(line);
				const size = Array.isArray(value) ? value[2] : undefined;
				const parsed =
					typeof size === 'string' ? /^(\d+)x(\d+)$/.exec(size) : null;
				if (parsed !== null) {
					finalCols = Number(parsed[1]);
					finalRows = Number(parsed[2]);
				}
			} catch {
				/* a malformed resize leaves the last good size */
			}
		}
	};
	try {
		const chunk = Buffer.alloc(READ_BYTES);
		for (;;) {
			const read = readSync(descriptor, chunk, 0, chunk.byteLength, bytes);
			if (read <= 0) break;
			bytes += read;
			pending = Buffer.concat([pending, chunk.subarray(0, read)]);
			let newline = pending.indexOf(0x0a);
			while (newline !== -1) {
				consume(pending.subarray(0, newline).toString('utf8'));
				pending = pending.subarray(newline + 1);
				newline = pending.indexOf(0x0a);
			}
		}
	} finally {
		closeSync(descriptor);
	}
	// A final line without its newline is an event cut off by the crash.
	return { bytes, eventCount, capturedInput, finalCols, finalRows };
}
