/**
 * Restores a presentation checkpoint into an emulator that may already show
 * something.
 *
 * A checkpoint is SerializeAddon output: it reproduces an emulator's state
 * only when written into a blank one, because it emits no reset first. A
 * display recovering onto a fresh presentation, or resuming after its last
 * resume was refused, still holds the screen it showed before. Written over
 * that, the checkpoint lands after the old text and the two screens mix.
 *
 * The emulator is returned to a blank state in-band, through the write
 * queue, rather than with `terminal.reset()`, which xterm runs synchronously
 * without resetting its escape parser or its pending writes:
 *
 * - CAN aborts any CSI, OSC or DCS the old stream was cut off inside, so the
 *   checkpoint's first bytes are not consumed by it.
 * - RIS clears both buffers, scrollback, modes, the scroll region and
 *   attributes. Written through the queue, it lands after any older output
 *   still waiting to be parsed, which it then wipes.
 * - Neither RIS nor `reset()` shows a cursor a program hid, and a checkpoint
 *   of a visible cursor says nothing about it, so the cursor is shown here; a
 *   checkpoint of a hidden cursor hides it again.
 */

/** The part of an xterm emulator restoration needs. */
export interface CheckpointRestoreTerminal {
	resize(cols: number, rows: number): void;
	write(data: string | Uint8Array, callback?: () => void): void;
}

export interface TerminalCheckpoint {
	readonly bytes: string | Uint8Array;
	readonly cols: number;
	readonly rows: number;
}

/** CAN, RIS, then show the cursor (DECTCEM set). */
export const BLANK_EMULATOR_SEQUENCE = '\x18\x1bc\x1b[?25h';

function writeParsed(
	terminal: CheckpointRestoreTerminal,
	data: string | Uint8Array,
): Promise<void> {
	return new Promise((resolve) => terminal.write(data, resolve));
}

/**
 * Blanks the emulator, sizes it to the checkpoint's grid and writes the
 * checkpoint. Resolves once the checkpoint is parsed.
 */
export async function restoreTerminalCheckpoint(
	terminal: CheckpointRestoreTerminal,
	checkpoint: TerminalCheckpoint,
): Promise<void> {
	await writeParsed(terminal, BLANK_EMULATOR_SEQUENCE);
	terminal.resize(checkpoint.cols, checkpoint.rows);
	await writeParsed(terminal, checkpoint.bytes);
}
