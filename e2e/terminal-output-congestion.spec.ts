import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { settledTerminalSessionId } from './support/terminal-session';
import { submitTerminalCommand } from './support/terminal';

async function activeSessionId(page: Page): Promise<string> {
	return await settledTerminalSessionId(page.locator('.terminal-panel:visible'));
}

async function writeToSession(page: Page, sessionId: string, data: string): Promise<void> {
	const panel = page.locator(
		`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"]`,
	);
	await submitTerminalCommand(page, data, panel);
}

// @covers terminal-stream-congestion-and-recovery: Burst and sustained-output outcomes
// @covers terminal-workspace: Congestion is not a connection failure
test('a high-volume terminal burst cannot kill the shared local application connection', async ({
	mainWindow,
}) => {
	test.setTimeout(30_000);
	const sessionId = await activeSessionId(mainWindow);
	const panel = mainWindow.locator(
		`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"]`,
	);
	const rows = panel.locator('.xterm-rows');
	const burstComplete = `terminay-burst-complete-${sessionId}`;
	const inputComplete = `terminay-input-after-burst-${sessionId}`;
	const burstCompleteBase64 = Buffer.from(burstComplete).toString('base64');
	const inputCompleteBase64 = Buffer.from(inputComplete).toString('base64');
	const terminalTabs = mainWindow.locator(
		'.project-workspace--active .terminal-tab-content',
	);
	const initialTerminalCount = await terminalTabs.count();

	// Generate enough real PTY output to cross the presentation budget several
	// times. The server-level regression advances the complete 200 MiB byte
	// range; this Electron test stays fast while exercising the real parser,
	// checkpoint hydration, xterm acknowledgement, and local MessagePort.
	await writeToSession(
		mainWindow,
		sessionId,
		`head -c 1048576 /dev/zero | tr '\\0' x; printf '\\n'; printf '%s' ${JSON.stringify(burstCompleteBase64)} | base64 -d; printf '\\n'\r`,
	);

	await expect
		.poll(async () => (await rows.textContent())?.includes(burstComplete) ?? false, {
			timeout: 20_000,
		})
		.toBe(true);
	await expect
		.poll(() =>
			mainWindow.evaluate(
				() =>
					(
						window as Window & {
							__terminayServerClientState?: string;
						}
					).__terminayServerClientState,
			),
		)
		.toBe('connected');

	await writeToSession(
		mainWindow,
		sessionId,
		`printf '%s' ${JSON.stringify(inputCompleteBase64)} | base64 -d; printf '\\n'\r`,
	);
	await expect
		.poll(async () => (await rows.textContent())?.includes(inputComplete) ?? false, {
			timeout: 5_000,
		})
		.toBe(true);

	await mainWindow.getByLabel('New terminal tab').click();
	await expect(terminalTabs).toHaveCount(initialTerminalCount + 1, {
		timeout: 5_000,
	});
	await expect(mainWindow.getByText('Server did not publish a terminal panel')).toHaveCount(0);
});

// @covers terminal-stream-congestion-and-recovery: Recovery never waits for PTY silence
test('sustained terminal output keeps checkpoint recovery moving without waiting for silence', { tag: '@heavy' }, async ({ mainWindow }) => {
	// Leave headroom for scheduling and checkpoint recovery beyond the
	// producer's twenty seconds of paced output.
	test.setTimeout(75_000);
	const sessionId = await activeSessionId(mainWindow);
	const panel = mainWindow.locator(`.terminal-panel[data-terminay-terminal-session-id="${sessionId}"]`);
	const rows = panel.locator('.xterm-rows');
	const progress = `terminay-live-progress-${sessionId}`;
	const complete = `terminay-live-complete-${sessionId}`;
	const progressBase64 = Buffer.from(progress).toString('base64');
	const completeBase64 = Buffer.from(complete).toString('base64');
	// One producer keeps the real PTY busy without spawning head, tr, sleep
	// and a decoder per chunk. The markers stay encoded in the echoed input.
	const producer = [
		'const chunk = "x".repeat(8192);',
		`const progress = Buffer.from("${progressBase64}", "base64").toString();`,
		`const complete = Buffer.from("${completeBase64}", "base64").toString();`,
		'let i = 0;',
		'function send() {',
		'  if (++i > 500) return console.log("\\n" + complete);',
		'  process.stdout.write(chunk);',
		'  if (i >= 100 && i <= 400) console.log("\\n" + progress);',
		'  setTimeout(send, 40);',
		'}',
		'send();',
	].join(' ');
	await writeToSession(mainWindow, sessionId, `node -e '${producer}'`);

	await expect.poll(async () => (await rows.textContent())?.includes(progress) ?? false, { timeout: 20_000 }).toBe(true);
	await expect(panel.getByText('Loading terminal…')).toHaveCount(0, { timeout: 10_000 });
	await expect.poll(async () => (await rows.textContent())?.includes(complete) ?? false, { timeout: 45_000 }).toBe(true);
});
