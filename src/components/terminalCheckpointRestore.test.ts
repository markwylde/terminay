import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import type { SerializeAddon as SerializeAddonType } from '@xterm/addon-serialize';
import type { Terminal as TerminalType } from '@xterm/headless';
import { restoreTerminalCheckpoint } from './terminalCheckpointRestore.ts';

// The server makes checkpoints with this emulator and serializer
// (packages/server-core/src/terminalService/presentationCheckpoint.ts). Both
// are CommonJS without named ESM exports.
const require = createRequire(import.meta.url);
const { Terminal } =
	require('@xterm/headless') as typeof import('@xterm/headless');
const { SerializeAddon } =
	require('@xterm/addon-serialize') as typeof import('@xterm/addon-serialize');

type Emulator = { terminal: TerminalType; serializer: SerializeAddonType };

function emulator(cols: number, rows: number): Emulator {
	const terminal = new Terminal({
		cols,
		rows,
		scrollback: 200,
		allowProposedApi: true,
	});
	const serializer = new SerializeAddon();
	terminal.loadAddon(serializer);
	return { terminal, serializer };
}

function write(terminal: TerminalType, data: string): Promise<void> {
	return new Promise((resolve) => terminal.write(data, resolve));
}

/** Every line of the active buffer, scrollback included. */
function lines(terminal: TerminalType): string[] {
	const buffer = terminal.buffer.active;
	const result: string[] = [];
	for (let i = 0; i < buffer.length; i++)
		result.push(buffer.getLine(i)?.translateToString(true) ?? '');
	while (result.length > 0 && result.at(-1) === '') result.pop();
	return result;
}

function cursorHidden(terminal: TerminalType): boolean {
	return (
		terminal as unknown as {
			_core: { coreService: { isCursorHidden: boolean } };
		}
	)._core.coreService.isCursorHidden;
}

/** What the server serializes: a source emulator after `output`. */
async function checkpointOf(cols: number, rows: number, output: string) {
	const source = emulator(cols, rows);
	await write(source.terminal, output);
	return {
		source,
		checkpoint: { bytes: source.serializer.serialize(), cols, rows },
	};
}

/** The panel's preparation before this change: `if (recovery) terminal.clear()`. */
async function restoreTheOldWay(
	terminal: TerminalType,
	checkpoint: { bytes: string; cols: number; rows: number },
	recovery: boolean,
) {
	if (recovery) terminal.clear();
	terminal.resize(checkpoint.cols, checkpoint.rows);
	await write(terminal, checkpoint.bytes);
}

// An agent TUI's screen, like the one the bug report showed mixed into the next.
const OLD_SCREEN =
	'An agent is now building outpainting\r\n' +
	'- sd.cpp already accepts masks\r\n' +
	'Waiting for 1 background agent\r\n'.repeat(6) +
	'> \x1b[3mrecap: old text\x1b[0m';
const CURRENT_SCREEN =
	'Agent finished\r\nPR #466 is open\r\n\r\n\x1b[1m* Baked for 26m\x1b[0m\r\n> ';

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('a checkpoint restored over an older screen used to mix the two screens', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);

	// Recovery after a refused resume: clear() kept the cursor line, and the
	// checkpoint's first line was appended to the old text on it.
	const recovered = emulator(40, 8);
	await write(recovered.terminal, OLD_SCREEN);
	await restoreTheOldWay(recovered.terminal, checkpoint, true);
	assert.notDeepEqual(lines(recovered.terminal), lines(source.terminal));
	assert.match(
		lines(recovered.terminal)[0] ?? '',
		/^> recap: old textAgent finished/,
	);

	// A fresh presentation after an earlier refusal prepared nothing: the
	// checkpoint was written after the whole old screen.
	const refreshed = emulator(40, 8);
	await write(refreshed.terminal, OLD_SCREEN);
	await restoreTheOldWay(refreshed.terminal, checkpoint, false);
	assert.notDeepEqual(lines(refreshed.terminal), lines(source.terminal));
	assert.ok(
		lines(refreshed.terminal).some((line) =>
			line.includes('Waiting for 1 background'),
		),
	);
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('a checkpoint restored over an older screen shows only the checkpoint', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(display.terminal, OLD_SCREEN);

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.deepEqual(lines(display.terminal), lines(source.terminal));
	assert.equal(display.serializer.serialize(), checkpoint.bytes);
	assert.ok(
		!lines(display.terminal).some((line) =>
			/old text|Waiting|outpainting/.test(line),
		),
	);
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('a checkpoint at a different grid is restored at its own grid with no older cell left', async () => {
	const { checkpoint } = await checkpointOf(30, 5, CURRENT_SCREEN);
	const display = emulator(80, 24);
	await write(display.terminal, `${'x'.repeat(80)}\r\n`.repeat(30));

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.equal(display.terminal.cols, 30);
	assert.equal(display.terminal.rows, 5);
	assert.equal(display.serializer.serialize(), checkpoint.bytes);
	assert.ok(!lines(display.terminal).some((line) => line.includes('x')));
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('an old display on the alternate screen comes back to the checkpoint on the normal screen', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(
		display.terminal,
		'normal history\r\n\x1b[?1049h\x1b[Hfull screen app',
	);

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.equal(display.terminal.buffer.active.type, 'normal');
	assert.deepEqual(lines(display.terminal), lines(source.terminal));
	assert.equal(display.serializer.serialize(), checkpoint.bytes);
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('old scrollback, attributes, scroll region and mouse tracking are replaced by the checkpoint', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(
		display.terminal,
		`${'old scrollback\r\n'.repeat(40)}\x1b[2;5r\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[1;31;44m`,
	);

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.deepEqual(lines(display.terminal), lines(source.terminal));
	assert.equal(display.serializer.serialize(), checkpoint.bytes);
	assert.equal(display.terminal.modes.mouseTrackingMode, 'none');
	assert.equal(display.terminal.modes.bracketedPasteMode, false);
	// Text written next carries no attribute the old program left set.
	await write(display.terminal, 'plain');
	const cursor = display.terminal.buffer.active;
	const cell = cursor
		.getLine(cursor.baseY + cursor.cursorY)
		?.getCell(cursor.cursorX - 1);
	assert.ok(cell?.isAttributeDefault());
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('a cursor the old program hid is shown again when the checkpoint shows it', async () => {
	const { checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(display.terminal, `${OLD_SCREEN}\x1b[?25l`);
	assert.equal(cursorHidden(display.terminal), true);

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.equal(cursorHidden(display.terminal), false);

	// And a checkpoint of a hidden cursor keeps it hidden.
	const hidden = await checkpointOf(40, 8, `${CURRENT_SCREEN}\x1b[?25l`);
	await restoreTerminalCheckpoint(display.terminal, hidden.checkpoint);
	assert.equal(cursorHidden(display.terminal), true);
});

for (const [kind, cut] of [
	['CSI', '\x1b[31'],
	['OSC', '\x1b]0;an unterminated title'],
	['DCS', '\x1bP1$qunterminated'],
] as const) {
	// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
	test(`an old stream cut inside a ${kind} sequence consumes none of the checkpoint`, async () => {
		const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
		const display = emulator(40, 8);
		await write(display.terminal, `${OLD_SCREEN}${cut}`);

		await restoreTerminalCheckpoint(display.terminal, checkpoint);

		assert.deepEqual(lines(display.terminal), lines(source.terminal));
		assert.equal(display.serializer.serialize(), checkpoint.bytes);
	});
}

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('output still queued from an earlier attachment does not land on the restored screen', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(display.terminal, OLD_SCREEN);
	// Written and not yet parsed when the checkpoint arrives.
	display.terminal.write('STALE PENDING OUTPUT');

	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	assert.deepEqual(lines(display.terminal), lines(source.terminal));
	assert.ok(!lines(display.terminal).some((line) => line.includes('STALE')));
});

// @covers terminal-stream-congestion-and-recovery: A checkpoint replaces the display it restores into
test('output after the checkpoint continues from the restored screen, as on the source', async () => {
	const { source, checkpoint } = await checkpointOf(40, 8, CURRENT_SCREEN);
	const display = emulator(40, 8);
	await write(display.terminal, OLD_SCREEN);
	await restoreTerminalCheckpoint(display.terminal, checkpoint);

	const tail = 'add the variations button\r\n\x1b[2Aoverwritten';
	await write(source.terminal, tail);
	await write(display.terminal, tail);

	assert.deepEqual(lines(display.terminal), lines(source.terminal));
	assert.equal(display.serializer.serialize(), source.serializer.serialize());
});
