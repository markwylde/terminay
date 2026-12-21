/**
 * The desktop's Display settings window on a real display: it opens when a
 * program asks for it, and never because the desktop's size changed.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createConnection } from 'node:net';
import test from 'node:test';
import {
	DESKTOP_RESIZE_LIMITS,
	DesktopInputGate,
	openDesktopStream,
	unixSocketConnector,
} from '../../dist/server/index.js';
import {
	DESKTOP_SESSION_SCRIPT,
	desktopSessionDirectory,
} from '../../dist/session/index.js';
import { realDisplayUnavailable, startDisplay } from '../support/display.mjs';
import { ENCODING, settle, Viewer } from '../support/viewer.mjs';

const script = path.join(desktopSessionDirectory(), DESKTOP_SESSION_SCRIPT);
const skip =
	realDisplayUnavailable() ??
	(existsSync('/usr/bin/xfsettingsd') ? undefined : 'missing the XFCE desktop');

/** What the desktop saved when its Display settings window was last open. */
const SAVED_BY_THE_WINDOW = `<?xml version="1.0" encoding="UTF-8"?>
<channel name="displays" version="1.0">
  <property name="ActiveProfile" type="string" value="Default"/>
  <property name="Notify" type="int" value="1"/>
</channel>
`;

async function until(what, probe, ms = 20_000) {
	const deadline = Date.now() + ms;
	while (true) {
		const found = await probe();
		if (found) return found;
		if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
		await settle(100);
	}
}

/** A display with the desktop session on it, whose settings daemon is up. */
async function desktop(t, { saved } = {}) {
	const display = await startDisplay();
	t.after(() => display.stop());
	const home = await mkdtemp(path.join(tmpdir(), 'terminay-dialog-'));
	// The desktop's programs may still be writing as they end.
	t.after(() => rm(home, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
	const runtime = path.join(home, 'runtime');
	await mkdir(runtime, { mode: 0o700 });
	if (saved !== undefined) {
		const channel = path.join(home, '.config/xfce4/xfconf/xfce-perchannel-xml');
		await mkdir(channel, { recursive: true });
		await writeFile(path.join(channel, 'displays.xml'), saved);
	}
	const busFile = path.join(home, 'bus');
	const log = [];
	const child = spawn('bash', [script], {
		env: {
			PATH: process.env.PATH,
			HOME: home,
			XAUTHORITY: display.cookie,
			XDG_RUNTIME_DIR: runtime,
			XFSETTINGSD_DEBUG: '1',
			TERMINAY_DESKTOP_DISPLAY: display.display,
			TERMINAY_DESKTOP_STATE_DIR: path.join(home, 'state'),
			TERMINAY_DESKTOP_HOME: home,
			TERMINAY_DESKTOP_BUS_FILE: busFile,
		},
		stdio: ['ignore', 'pipe', 'pipe'],
		detached: true,
	});
	child.stdout.on('data', (chunk) => log.push(chunk));
	child.stderr.on('data', (chunk) => log.push(chunk));
	t.after(async () => {
		try {
			process.kill(-child.pid, 'SIGTERM');
		} catch {
			// Already gone.
		}
		await until('session ended', () => child.exitCode !== null || child.signalCode !== null);
	});
	const text = () => Buffer.concat(log).toString();
	const seen = (line) => text().split(line).length - 1;
	// The daemon watches the display's outputs from here on.
	await until('settings daemon', () => seen('Detected output') > 0);
	await settle(1500);
	const windows = async () =>
		(await display.x('xwininfo', ['-root', '-tree']))
			.split('\n')
			.filter((line) => line.includes('xfce4-display-settings'));
	const running = () => child.exitCode === null && child.signalCode === null;
	return { display, home, busFile, seen, windows, running };
}

/** The desktop's one output, as `xrandr` names its state. */
const output = async (display) =>
	/^VNC-0 (\w+)/m.exec(await display.x('xrandr', []))[1];

/** ExtendedDesktopSize answers to this viewer (1) saying "invalid layout" (3). */
function refusals(bytes) {
	let count = 0;
	for (let at = 0; at + 12 <= bytes.length; at++)
		if (
			bytes.readUInt16BE(at) === 1 &&
			bytes.readUInt16BE(at + 2) === 3 &&
			bytes.readInt32BE(at + 8) === ENCODING.extendedDesktopSize
		)
			count++;
	return count;
}

// @covers server-desktop: A size too small to show leaves the desktop's size
test('a tab that collapses leaves the desktop its size and its output', { skip }, async (t) => {
	const display = await startDisplay();
	t.after(() => display.stop());
	const relay = await openDesktopStream({
		connector: unixSocketConnector(display.socket),
		mode: 'control',
		authority: { signal: new AbortController().signal, assert: () => {} },
		withPassword: (_as, callback) => callback(display.passwords.full),
		limits: { inputBytes: 4 * 1024 * 1024, clipboardBytes: 1024 * 1024 },
		gate: new DesktopInputGate(),
		resize: DESKTOP_RESIZE_LIMITS,
	});
	t.after(() => relay.destroy());
	const viewer = await new Viewer(relay).connect();
	await viewer.setEncodings([ENCODING.raw, ENCODING.extendedDesktopSize]);
	await viewer.resize(1139, 900);
	await until('first size', async () => (await display.size()) === '1139x900');
	for (const [width, height] of [
		[0, 0],
		[1, 1],
		[20, 700],
		[700, 20],
		[31, 32],
		[32, 31],
	]) {
		viewer.raw = Buffer.alloc(0);
		await viewer.resize(width, height);
		// One pixel, so the answer is not lost among the picture's bytes.
		await viewer.send(Buffer.from([3, 1, 0, 0, 0, 0, 0, 1, 0, 1]));
		// noVNC asks for no other size until this one is answered.
		await until(`answer to ${width}x${height}`, () => refusals(viewer.raw) > 0);
		assert.equal(await output(display), 'connected', `${width}x${height}`);
		assert.equal(await display.size(), '1139x900', `${width}x${height}`);
	}
	// The tab comes back, narrower, and the desktop follows it.
	await viewer.resize(450, 900);
	await until('narrow size', async () => (await display.size()) === '450x900');
	await viewer.resize(32, 32);
	await until('smallest size', async () => (await display.size()) === '32x32');
	assert.equal(await output(display), 'connected');
});

for (const [name, saved] of [
	['a new desktop', undefined],
	['a desktop whose Display settings were opened before', SAVED_BY_THE_WINDOW],
])
	// @covers server-desktop: Display settings open only when asked for
	// @covers bot-desktop: Display settings open only when asked for
	test(`an output that goes and comes back opens no Display window on ${name}`, { skip }, async (t) => {
		const { display, seen, windows, running } = await desktop(t, { saved });
		// Straight to the display server, past the relay: whatever makes the
		// output come and go, the desktop does not answer with a window.
		const viewer = await new Viewer(createConnection(display.socket)).connect(
			display.passwords.full,
		);
		t.after(() => viewer.close());
		await viewer.setEncodings([ENCODING.raw, ENCODING.extendedDesktopSize]);
		await viewer.resize(1, 1);
		await until('output gone', async () => (await output(display)) === 'disconnected');
		// The daemon reads the outputs a moment after they change. Back too soon,
		// it would never know one had gone, and nothing would be tested.
		const noticed = await until('', () => seen('Output disconnected') > 0, 4000).catch(() => false);
		// Debian 12's daemon, told to do nothing, does not look at all.
		if (!noticed) assert.equal(seen('RRScreenChangeNotify event'), 0, 'the daemon looked, and missed it');
		await viewer.resize(1139, 900);
		await until('output back', async () => (await output(display)) === 'connected');
		assert.equal(await display.size(), '1139x900');
		if (noticed) await until('daemon sees it back', () => seen('New output connected') > 0);
		await settle(3000);
		assert.deepEqual(await windows(), []);
		assert.ok(running(), 'the desktop was there to answer');
	});

// @covers server-desktop: Display settings open only when asked for
// @covers bot-desktop: Display settings open only when asked for
test('the Display window opens when a program asks for it', { skip }, async (t) => {
	const { display, home, busFile, windows } = await desktop(t);
	const child = spawn('xfce4-display-settings', [], {
		env: {
			...display.env,
			HOME: home,
			DBUS_SESSION_BUS_ADDRESS: (await readFile(busFile, 'utf8')).trim(),
		},
		stdio: 'ignore',
	});
	t.after(() => child.kill());
	await until('Display window', async () => (await windows()).length > 0);
});
