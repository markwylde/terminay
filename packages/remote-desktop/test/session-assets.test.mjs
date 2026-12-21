import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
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

// @covers server-desktop: Display settings open only when asked for
// @covers bot-desktop: Display settings open only when asked for
test('the session tells XFCE to do nothing when its screen comes back, over the user\'s saved choice', async (t) => {
	const home = await mkdtemp(join(tmpdir(), 'terminay-session-config-'));
	t.after(() => rm(home, { recursive: true, force: true }));
	const script = await readFile(join(desktopSessionDirectory(), DESKTOP_SESSION_SCRIPT), 'utf8');
	// The script's own function, run without a display to start a desktop on.
	const start = script.indexOf('write_xfce_config() {');
	const end = script.indexOf('\n}\n', start);
	assert.ok(start >= 0 && end > start);
	await promisify(execFile)('bash', [
		'-euc',
		`${script.slice(start, end + 3)}write_xfce_config "$1/config" "$1/data"`,
		'bash',
		home,
	]);
	const channel = await readFile(
		join(home, 'config/xfce4/xfconf/xfce-perchannel-xml/displays.xml'),
		'utf8',
	);
	assert.match(channel, /<channel name="displays"/);
	assert.match(channel, /<property name="Notify" type="int" value="0" unlocked=";"\/>/);
});
