import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import {
	DESKTOP_CONTROL_SCRIPT,
	DESKTOP_SESSION_SCRIPT,
	DISPLAY_LAUNCHER_SCRIPT,
	desktopSessionDirectory,
} from '../dist/session/index.js';

test('the build ships the session, launcher and control program, executable', async () => {
	for (const name of [DESKTOP_SESSION_SCRIPT, DISPLAY_LAUNCHER_SCRIPT, DESKTOP_CONTROL_SCRIPT]) {
		const info = await stat(join(desktopSessionDirectory(), name));
		assert.ok(info.isFile(), name);
		assert.ok((info.mode & 0o111) !== 0, `${name} is executable`);
	}
});

test('the shipped control program is the bot image\'s, byte for byte', async () => {
	const shipped = await readFile(join(desktopSessionDirectory(), DESKTOP_CONTROL_SCRIPT));
	const source = await readFile(new URL('../../../docker/terminay-bot/bin/terminay-desktop-control.py', import.meta.url));
	assert.deepEqual(shipped, source);
});
