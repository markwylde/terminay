import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { pickOption, settingsChoice } from './support/settings';
import { submitTerminalCommand } from './support/terminal';
import { activeTerminalPanel, createTerminal } from './support/terminal-session';

/**
 * MCP permission approvals end to end (ADR-0031). A stub script in a real
 * terminal sends MCP requests on that terminal's own control socket and
 * capability, framed exactly as the stdio adapter frames them. With the
 * default policy, managing automations asks inline in the terminal's pane,
 * and reading them does not.
 */

const MCP_SCRIPT = `
import { connect } from 'node:net';
const [op, name] = process.argv.slice(2);
const params =
	op === 'create_automation'
		? {
				name,
				trigger: { kind: 'schedule', cron: '0 9 * * 1-5' },
				action: { kind: 'runCommand', command: 'echo digest-' + name },
			}
		: {};
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
socket.on('connect', () => {
	socket.write(JSON.stringify({
		id: 'mcp-1',
		token: process.env.TERMINAY_CONTROL_TOKEN,
		version: 1,
		op,
		params,
	}) + '\\n');
});
socket.on('data', (chunk) => {
	buffer += chunk;
	const end = buffer.indexOf('\\n');
	if (end < 0) return;
	const response = JSON.parse(buffer.slice(0, end));
	const outcome =
		op === 'get_mcp_capabilities' && response.ok
			? 'create_automation=' + response.result.tools.find((tool) => tool.tool === 'create_automation').permission
			: response.ok
				? 'ok'
				: response.error.code;
	console.log(['RESULT', op, name, outcome].filter(Boolean).join(' '));
	socket.end();
});
socket.on('error', (error) => {
	console.error(error.message);
	process.exit(2);
});
`;

/** Sends one operation with the parameters in a file, and reports its outcome
 * or, for capability discovery, the policy the server reports for sending. */
const NOTIFICATION_SCRIPT = `
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
const [op, tag, paramsFile] = process.argv.slice(2);
const params = paramsFile ? JSON.parse(readFileSync(paramsFile, 'utf8')) : {};
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
socket.on('connect', () => {
	socket.write(JSON.stringify({ id: 'mcp-1', token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op, params }) + '\\n');
});
socket.on('data', (chunk) => {
	buffer += chunk;
	const end = buffer.indexOf('\\n');
	if (end < 0) return;
	const response = JSON.parse(buffer.slice(0, end));
	const outcome = !response.ok
		? response.error.code
		: op === 'get_mcp_capabilities'
			? 'send_notification=' + response.result.tools.find((tool) => tool.tool === 'send_notification').permission
			: typeof response.result.notification === 'string'
				? 'handle'
				: 'ok';
	console.log(['RESULT', op, tag, outcome].join(' '));
	socket.end();
});
socket.on('error', (error) => { console.error(error.message); process.exit(2); });
`;

/** Sends one terminal-management operation with the parameters in a file,
 * naming its own terminal when the parameters say `terminal: "self"`, and
 * reports the outcome. */
const TERMINAL_SCRIPT = `
import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
const [op, tag, paramsFile] = process.argv.slice(2);
const params = JSON.parse(readFileSync(paramsFile, 'utf8'));
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
let next = 0;
const send = (operation, body) =>
	socket.write(JSON.stringify({ id: 'mcp-' + ++next, token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op: operation, params: body }) + '\\n');
socket.on('connect', () => {
	if (params.terminal === 'self') send('list_terminals', {});
	else send(op, params);
});
socket.on('data', (chunk) => {
	buffer += chunk;
	let end;
	while ((end = buffer.indexOf('\\n')) >= 0) {
		const response = JSON.parse(buffer.slice(0, end));
		buffer = buffer.slice(end + 1);
		if (response.id === 'mcp-1' && params.terminal === 'self') {
			params.terminal = response.result.terminals.find((row) => row.self).terminal;
			send(op, params);
			continue;
		}
		console.log(['RESULT', op, tag, response.ok ? 'ok' : response.error.code].join(' '));
		socket.end();
	}
});
socket.on('error', (error) => { console.error(error.message); process.exit(2); });
`;

const PHONE = { x: 40, y: 40, width: 390, height: 740 } as const;

const strip = (page: Page): Locator =>
	page.locator('.project-workspace--active .terminal-mcp-approval:visible');

const rows = (page: Page): Locator =>
	page.locator('.project-workspace--active .terminal-panel:visible .xterm-rows');

async function automationNames(userDataDir: string): Promise<string[]> {
	try {
		const state = JSON.parse(
			await readFile(path.join(userDataDir, 'automations.v1.json'), 'utf8'),
		) as { automations: { name: string }[] };
		return state.automations.map((automation) => automation.name).sort();
	} catch {
		return [];
	}
}

// @covers mcp-permissions: Inline approval prompt
test('managing automations over MCP asks inline in the calling terminal', async ({
	mainWindow,
	electronApp,
	userDataDir,
}) => {
	test.setTimeout(120_000);
	const script = path.join(userDataDir, 'mcp-approval-e2e.mjs');
	await writeFile(script, MCP_SCRIPT);
	const run = (op: string, name = '') =>
		submitTerminalCommand(
			mainWindow,
			`'${process.execPath}' '${script}' ${op} ${name}`,
			activeTerminalPanel(mainWindow),
		);

	await run('get_mcp_capabilities');
	await expect(rows(mainWindow)).toContainText(
		'RESULT get_mcp_capabilities create_automation=ask',
	);

	// Reading automations is Always Allow by default: no prompt.
	await run('list_automations');
	await expect(rows(mainWindow)).toContainText('RESULT list_automations ok');
	await expect(strip(mainWindow)).toHaveCount(0);

	// Creating one asks, naming the terminal and the action, with full details.
	await run('create_automation', 'Digest');
	await expect(strip(mainWindow)).toContainText(
		'in Terminal 1 wants to add the automation "Digest", which runs',
	);
	await expect(strip(mainWindow)).toContainText('Full automation management');
	// The terminal's tab asks for attention while the request waits.
	await expect(
		mainWindow.getByRole('img', { name: 'Waiting for your approval' }),
	).toBeVisible();
	await strip(mainWindow).getByRole('button', { name: 'Show details' }).click();
	await expect(strip(mainWindow)).toContainText('echo digest-Digest');
	await strip(mainWindow)
		.getByRole('button', { name: 'Allow one time' })
		.click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Digest ok',
	);
	await expect(strip(mainWindow)).toHaveCount(0);
	await expect.poll(() => automationNames(userDataDir)).toEqual(['Digest']);

	// Allow one time grants nothing more; Decline refuses and changes nothing.
	await run('create_automation', 'Declined');
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Declined permission_declined',
	);
	expect(await automationNames(userDataDir)).toEqual(['Digest']);

	// Allow this session covers this terminal's later requests.
	await run('create_automation', 'Session');
	await strip(mainWindow)
		.getByRole('button', { name: 'Allow this session' })
		.click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Session ok',
	);
	await run('create_automation', 'Granted');
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Granted ok',
	);
	await expect(strip(mainWindow)).toHaveCount(0);
	await run('get_mcp_capabilities');
	await expect(rows(mainWindow)).toContainText(
		'RESULT get_mcp_capabilities create_automation=allow',
	);

	// Another terminal holds no grant, and the prompt works at phone width.
	await createTerminal(mainWindow);
	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds(next);
	}, PHONE);
	await run('create_automation', 'Phone');
	await expect(strip(mainWindow)).toContainText(
		'wants to add the automation "Phone"',
	);
	await expect(strip(mainWindow)).toBeInViewport();
	await strip(mainWindow)
		.getByRole('button', { name: 'Allow one time' })
		.click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Phone ok',
	);
	await expect
		.poll(() => automationNames(userDataDir))
		.toEqual(['Digest', 'Granted', 'Phone', 'Session']);
});

// @covers mcp-permissions: Inline approval prompt
// @covers terminal-workspace: The chrome around a terminal uses shared parts
test('the approval prompt sits at the bottom of the calling terminal pane, below its output', async ({
	mainWindow,
	electronApp,
	userDataDir,
}, testInfo) => {
	test.setTimeout(120_000);
	const script = path.join(userDataDir, 'mcp-approval-bottom-e2e.mjs');
	await writeFile(script, MCP_SCRIPT);
	const run = (name: string) =>
		submitTerminalCommand(
			mainWindow,
			`'${process.execPath}' '${script}' create_automation ${name}`,
			activeTerminalPanel(mainWindow),
		);
	const panel = mainWindow.locator(
		'.project-workspace--active .terminal-panel:visible',
	);
	const output = panel.locator('.terminal-panel-root');
	const box = async (locator: Locator) => {
		const found = await locator.boundingBox();
		if (found === null) throw new Error('The element has no box.');
		return found;
	};
	const expectAtBottom = async () => {
		const stripBox = await box(strip(mainWindow));
		const outputBox = await box(output);
		const panelBox = await box(panel);
		// Below the terminal output, not above it.
		expect(stripBox.y).toBeGreaterThanOrEqual(outputBox.y + outputBox.height - 1);
		// Its bottom edge is the pane's bottom edge.
		expect(
			Math.abs(stripBox.y + stripBox.height - (panelBox.y + panelBox.height)),
		).toBeLessThanOrEqual(1);
	};

	const expectAnswersInView = async () => {
		for (const name of ['Allow one time', 'Allow this session', 'Decline']) {
			await expect(
				strip(mainWindow).getByRole('button', { name }),
			).toBeInViewport({ ratio: 1 });
		}
		// The pinned answers never paint over the details toggle above them.
		const toggle = strip(mainWindow).getByRole('button', {
			name: /^(Show|Hide) details$/,
		});
		expect(
			await toggle.evaluate((button) => {
				const rect = button.getBoundingClientRect();
				const x = rect.left + rect.width / 2;
				return [0.25, 0.5, 0.75].every((at) => {
					const hit = document.elementFromPoint(x, rect.top + rect.height * at);
					return hit !== null && button.contains(hit);
				});
			}),
		).toBe(true);
	};
	/** Opening the details grows the request upward from the pane's bottom. */
	const expectDetailsGrowUpward = async (name: string) => {
		const closed = await box(strip(mainWindow));
		await strip(mainWindow).getByRole('button', { name: 'Show details' }).click();
		await expect(strip(mainWindow)).toContainText(`echo digest-${name}`);
		await expect
			.poll(async () => (await box(strip(mainWindow))).y)
			.toBeLessThan(closed.y);
		const open = await box(strip(mainWindow));
		expect(
			Math.abs(open.y + open.height - (closed.y + closed.height)),
		).toBeLessThanOrEqual(1);
		await expectAtBottom();
		await expectAnswersInView();
	};

	await run('Bottom');
	await expect(strip(mainWindow)).toContainText(
		'wants to add the automation "Bottom"',
	);
	await expectAtBottom();
	await expectAnswersInView();
	// The request takes no focus: typing still goes to the terminal.
	await expect(panel.locator('.xterm-helper-textarea')).toBeFocused();
	await mainWindow.screenshot({ path: testInfo.outputPath('approval-at-bottom.png') });

	// A notice at the bottom of the terminal sits above the request, not on it.
	await expect
		.poll(async () =>
			panel.evaluate((element) =>
				getComputedStyle(element).getPropertyValue('--terminal-mcp-approval'),
			),
		)
		.toMatch(/^\d+px$/);
	const notice = await panel.evaluate((element) => {
		const overlays = document.createElement('div');
		overlays.className = 'terminal-panel-bottom-overlays';
		overlays.dataset.e2eProbe = '';
		const item = document.createElement('div');
		item.style.height = '24px';
		overlays.append(item);
		element.append(overlays);
		const rect = item.getBoundingClientRect();
		overlays.remove();
		return { bottom: rect.bottom };
	});
	expect(notice.bottom).toBeLessThanOrEqual((await box(strip(mainWindow))).y);

	// Opening the details keeps it at the bottom, answers in view.
	await expectDetailsGrowUpward('Bottom');
	await mainWindow.screenshot({
		path: testInfo.outputPath('approval-at-bottom-details.png'),
	});
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation Bottom permission_declined',
	);
	// Once answered, it gives its offset back.
	await expect(strip(mainWindow)).toHaveCount(0);
	expect(
		await panel.evaluate((element) =>
			element.style.getPropertyValue('--terminal-mcp-approval'),
		),
	).toBe('');

	// The same at phone width.
	const nativeWindow = await electronApp.browserWindow(mainWindow);
	await nativeWindow.evaluate((window, next) => {
		window.setBounds(next);
	}, PHONE);
	await run('PhoneBottom');
	await expect(strip(mainWindow)).toContainText(
		'wants to add the automation "PhoneBottom"',
	);
	await expectAtBottom();
	await expectAnswersInView();
	await mainWindow.screenshot({
		path: testInfo.outputPath('approval-at-bottom-phone.png'),
	});
	await expectDetailsGrowUpward('PhoneBottom');
	await mainWindow.screenshot({
		path: testInfo.outputPath('approval-at-bottom-phone-details.png'),
	});
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT create_automation PhoneBottom permission_declined',
	);
});

/** A detail row in the open prompt: its label and value side by side. */
const detail = (page: Page, label: string): Locator =>
	strip(page)
		.locator('.terminal-mcp-approval-details > div')
		.filter({ has: page.locator('dt', { hasText: new RegExp(`^${label}$`) }) })
		.locator('dd');

test('terminal-management prompts state the keys a write presses and where a terminal opens (#1017)', async ({
	mainWindow,
	appHarness,
	userDataDir,
}, testInfo) => {
	test.setTimeout(120_000);
	const script = path.join(userDataDir, 'mcp-terminal-details-e2e.mjs');
	await writeFile(script, TERMINAL_SCRIPT);
	const send = async (op: string, tag: string, params: object) => {
		const file = path.join(userDataDir, `mcp-terminal-details-${tag}.json`);
		await writeFile(file, JSON.stringify(params));
		await submitTerminalCommand(
			mainWindow,
			`'${process.execPath}' '${script}' ${op} ${tag} '${file}'`,
			activeTerminalPanel(mainWindow),
		);
	};

	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'terminay-mcp',
	});
	await pickOption(settingsChoice(settings, 'Full terminal management'), 'ask');
	await expect(settings.getByText('Saved', { exact: true })).toBeVisible();
	await settings.close();
	await mainWindow.bringToFront();

	// A write that presses Enter says so, next to Submit No.
	await send('write_terminal', 'keyed', {
		terminal: 'self',
		text: 'echo typed-by-agent',
		keys: ['Enter'],
	});
	// Even collapsed, the prompt says the write presses Enter.
	await expect(strip(mainWindow)).toContainText(', then press Enter');
	await strip(mainWindow).getByRole('button', { name: 'Show details' }).click();
	await expect(detail(mainWindow, 'Text')).toHaveText('echo typed-by-agent');
	await expect(detail(mainWindow, 'Keys')).toHaveText('Enter');
	await expect(detail(mainWindow, 'Submit')).toHaveText('No');
	await mainWindow.screenshot({
		path: testInfo.outputPath('write-terminal-prompt-keys.png'),
	});
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT write_terminal keyed permission_declined',
	);

	// Opening a terminal names the shell profile and the project it opens in.
	await send('open_terminal', 'opened', {
		name: 'Builds',
		shell_profile: 'zsh-login',
	});
	await expect(strip(mainWindow)).toContainText('wants to open a new terminal');
	await strip(mainWindow).getByRole('button', { name: 'Show details' }).click();
	await expect(detail(mainWindow, 'Name')).toHaveText('Builds');
	await expect(detail(mainWindow, 'Shell profile')).toHaveText('zsh-login');
	await expect(detail(mainWindow, 'Project')).not.toBeEmpty();
	await mainWindow.screenshot({
		path: testInfo.outputPath('open-terminal-prompt-profile-project.png'),
	});
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT open_terminal opened permission_declined',
	);
});

test('Notifications is set from one window and governs sends asked for in another', async ({
	mainWindow,
	appHarness,
	userDataDir,
}) => {
	test.setTimeout(120_000);
	const script = path.join(userDataDir, 'mcp-notification-e2e.mjs');
	const params = path.join(userDataDir, 'mcp-notification-e2e.json');
	await writeFile(script, NOTIFICATION_SCRIPT);
	await writeFile(
		params,
		JSON.stringify({ title: 'Review ready', body: 'Three files changed' }),
	);
	const run = (op: string, tag: string, withParams = false) =>
		submitTerminalCommand(
			mainWindow,
			`'${process.execPath}' '${script}' ${op} ${tag}${withParams ? ` '${params}'` : ''}`,
			activeTerminalPanel(mainWindow),
		);

	// Always Allow on a fresh server: the send returns a handle and nothing asks.
	await run('get_mcp_capabilities', 'fresh');
	await expect(rows(mainWindow)).toContainText(
		'RESULT get_mcp_capabilities fresh send_notification=allow',
	);
	await run('send_notification', 'allowed', true);
	await expect(rows(mainWindow)).toContainText(
		'RESULT send_notification allowed handle',
	);
	await expect(strip(mainWindow)).toHaveCount(0);

	// --- Ask Permission, set in the Settings window, applies in this one ----
	const settings = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'terminay-mcp',
	});
	const policy = settingsChoice(settings, 'Notifications');
	await expect(policy).toHaveAttribute('data-value', 'allow');
	await pickOption(policy, 'ask');
	await expect(settings.getByText('Saved', { exact: true })).toBeVisible();
	await mainWindow.bringToFront();
	await run('get_mcp_capabilities', 'asking');
	await expect(rows(mainWindow)).toContainText(
		'RESULT get_mcp_capabilities asking send_notification=ask',
	);
	await run('send_notification', 'declined', true);
	await expect(strip(mainWindow)).toContainText(
		'wants to send a notification titled "Review ready": "Three files changed"',
	);
	await expect(strip(mainWindow)).toContainText('Notifications');
	await strip(mainWindow).getByRole('button', { name: 'Decline' }).click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT send_notification declined permission_declined',
	);
	await run('send_notification', 'once', true);
	await strip(mainWindow)
		.getByRole('button', { name: 'Allow one time' })
		.click();
	await expect(rows(mainWindow)).toContainText(
		'RESULT send_notification once handle',
	);
	await expect(strip(mainWindow)).toHaveCount(0);

	// A Settings window opened afresh reads the same server-owned value.
	await settings.close();
	const reopened = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'terminay-mcp',
	});
	const reread = settingsChoice(reopened, 'Notifications');
	await expect(reread).toHaveAttribute('data-value', 'ask');

	// --- Never Allow refuses without asking ---------------------------------
	await pickOption(reread, 'deny');
	await expect(reopened.getByText('Saved', { exact: true })).toBeVisible();
	await mainWindow.bringToFront();
	await run('send_notification', 'denied', true);
	await expect(rows(mainWindow)).toContainText(
		'RESULT send_notification denied permission_denied',
	);
	await expect(strip(mainWindow)).toHaveCount(0);
});
