import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { chooseOption, settingsSwitch } from './support/settings';
import { folderGroup, folderTerminals } from './support/folders';
import { runShellCommand } from './support/terminal-input';
import {
	activeTerminalPanel,
	createTerminal,
	terminalPanelForSession,
} from './support/terminal-session';
import { setProjectRoot } from './support/ui';

/**
 * Shell integration and terminal command defaults end to end (ADR-0081,
 * ADR-0082). A fake `codex` (e2e/fixtures/fake-codex-bin) is first on the
 * server's PATH; its help lists `--no-daemon`, so the built-in agents
 * extension's command default applies and new zsh and bash terminals define
 * `codex` as a function that adds it. The fake prints the arguments it got.
 * A fake `opencode` beside it lists `--standalone` and, without it, behaves
 * like opencode 2.4's shared background service (#943).
 */

const WITH_DEFAULT = 'FAKE-CODEX ARGS:[--no-daemon resume --last]';
const WITHOUT_DEFAULT = 'FAKE-CODEX ARGS:[resume --last]';

function terminalText(panel: Locator): Promise<string> {
	return panel.locator('.xterm-rows').innerText();
}

/** Open a terminal, run one command in it, and return its panel. */
async function runInNewTerminal(page: Page, command: string): Promise<Locator> {
	const sessionId = await createTerminal(page);
	await runShellCommand(page, command, sessionId);
	return terminalPanelForSession(page, sessionId);
}

/**
 * Open terminals until one starts after the extension has answered: the
 * answer is never awaited at launch, so the first terminals may predate it.
 */
async function terminalWithDefaults(
	page: Page,
	{ opencode = false }: { opencode?: boolean } = {},
): Promise<string> {
	let sessionId = '';
	await expect(async () => {
		sessionId = await createTerminal(page);
		await runShellCommand(page, 'codex resume --last', sessionId);
		const panel = terminalPanelForSession(page, sessionId);
		await expect
			.poll(() => terminalText(panel), { timeout: 60_000 })
			.toContain('FAKE-CODEX ARGS:');
		expect(await terminalText(panel)).toContain(WITH_DEFAULT);
		if (opencode) {
			// opencode's default is probed separately, and may answer later.
			await runShellCommand(
				page,
				'type opencode | head -1 | sed "s/^/TYPE-OPENCODE /"',
				sessionId,
			);
			// Only the output, not the echoed command line, has this text.
			await expect
				.poll(() => terminalText(panel), { timeout: 60_000 })
				.toContain('TYPE-OPENCODE opencode');
			expect(await terminalText(panel)).toContain(
				'TYPE-OPENCODE opencode is a function',
			);
		}
	}).toPass({ timeout: opencode ? 30_000 : 60_000, intervals: [1_000] });
	return sessionId;
}

test('a bash terminal runs codex with --no-daemon and keeps the user in control', async ({
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const sessionId = await terminalWithDefaults(mainWindow);
	const panel = terminalPanelForSession(mainWindow, sessionId);
	// The default is a shell function, and only for the command it names.
	await runShellCommand(
		mainWindow,
		// biome-ignore lint/suspicious/noTemplateCurlyInString: bash parameter expansion
		'echo kind=$(type -t codex) ns=${TERMINAY_COMMAND_DEFAULTS-unset}',
		sessionId,
	);
	await expect
		.poll(() => terminalText(panel), { timeout: 60_000 })
		.toContain('kind=function ns=unset');
	// `command` bypasses the function, as it would any shell function.
	await runShellCommand(mainWindow, 'command codex resume --last', sessionId);
	await expect
		.poll(() => terminalText(panel), { timeout: 60_000 })
		.toContain(WITHOUT_DEFAULT);
});

test('a zsh terminal runs codex with --no-daemon', async ({
	appHarness,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	// The account shell is bash; a zsh profile made the default starts zsh.
	const settingsWindow = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'shell-launch',
	});
	await expect(settingsWindow.locator('.shell-profiles')).toHaveAttribute(
		'aria-busy',
		'false',
	);
	await settingsWindow.getByRole('button', { name: 'New profile' }).click();
	const editor = settingsWindow.getByRole('dialog', {
		name: 'Create shell profile',
	});
	await editor.getByLabel('Name').fill('E2E zsh');
	await chooseOption(editor, 'Target type', 'executable');
	await editor
		.getByRole('textbox', { name: 'Executable', exact: true })
		.fill('/usr/bin/zsh');
	await editor.getByRole('button', { name: 'Validate and save' }).click();
	await expect(editor).toHaveCount(0);
	await chooseOption(settingsWindow, 'Default shell profile', 'E2E zsh');
	await settingsWindow.close();

	const sessionId = await terminalWithDefaults(mainWindow);
	await runShellCommand(
		mainWindow,
		'print -r -- "kind=$(whence -w codex) shell=$ZSH_NAME"',
		sessionId,
	);
	await expect
		.poll(() => terminalText(terminalPanelForSession(mainWindow, sessionId)), {
			timeout: 60_000,
		})
		.toContain('kind=codex: function shell=zsh');
});

test('turning shell integration off leaves new terminals without the function', async ({
	appHarness,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	await terminalWithDefaults(mainWindow);
	const settingsWindow = await appHarness.openSettingsWindow({
		page: mainWindow,
		sectionId: 'shell-integration',
	});
	const toggle = settingsSwitch(settingsWindow, 'Shell integration');
	await expect(toggle).toBeChecked();
	await toggle.click();
	await expect(toggle).not.toBeChecked();
	// The change is saved before the window goes.
	await expect(settingsWindow.locator('.settings-status')).toHaveText('Saved');
	await settingsWindow.close();

	const panel = await runInNewTerminal(
		mainWindow,
		'echo kind=$(type -t codex); codex resume --last',
	);
	await expect
		.poll(() => terminalText(panel), { timeout: 60_000 })
		.toContain(WITHOUT_DEFAULT);
	expect(await terminalText(panel)).toContain('kind=file');
});

test("the Codex launcher types codex's default after the executable", async ({
	createWorkspace,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	await terminalWithDefaults(mainWindow);
	const workspace = await createWorkspace({ name: 'command-default-launcher' });
	await setProjectRoot(mainWindow, workspace.rootDir);
	const row = folderGroup(mainWindow, 'General').locator(
		'.folders-tree__new-terminal-row',
	);
	const codex = row.getByRole('button', { name: 'Codex', exact: true });
	await expect(codex).toHaveCount(1, { timeout: 60_000 });
	await row.hover();
	const before = await folderTerminals(mainWindow, 'General').count();
	await codex.click();
	await expect(folderTerminals(mainWindow, 'General')).toHaveCount(before + 1, {
		timeout: 60_000,
	});
	await expect
		.poll(() => terminalText(activeTerminalPanel(mainWindow)), {
			timeout: 60_000,
		})
		.toContain('FAKE-CODEX ARGS:[--no-daemon]');
});

/** Creates a workflow on the terminal it runs in, through the control socket. */
const CREATE_WORKFLOW_SCRIPT = `
import { connect } from 'node:net';
const [name] = process.argv.slice(2);
const socket = connect(process.env.TERMINAY_CONTROL_SOCKET);
let buffer = '';
socket.on('connect', () => {
	socket.write(JSON.stringify({ id: 'mcp-1', token: process.env.TERMINAY_CONTROL_TOKEN, version: 1, op: 'create_workflow', params: { name, steps: [{ title: 'One' }] } }) + '\\n');
});
socket.on('data', (chunk) => {
	buffer += chunk;
	const end = buffer.indexOf('\\n');
	if (end < 0) return;
	const response = JSON.parse(buffer.slice(0, end));
	console.log(response.ok ? 'CREATED ' + response.result.workflow.name : 'REFUSED ' + response.error.code);
	socket.end();
});
`;

test('two opencode terminals each reach Terminay MCP as their own terminal', async ({
	mainWindow,
	userDataDir,
}) => {
	test.setTimeout(240_000);
	const script = path.join(userDataDir, 'create-workflow.mjs');
	await writeFile(script, CREATE_WORKFLOW_SCRIPT);
	const seen: { name: string; args: string; workflow: string }[] = [];
	// Each terminal is driven while it is the active tab: it gets its own
	// workflow, then its opencode asks for "the terminal you are running in",
	// as an agent does. The first opencode starts the shared service.
	for (const name of ['Workflow-A', 'Workflow-B']) {
		// Prefer a terminal that already has opencode's default. Without one
		// (as before #943 was fixed) carry on, so the assertions below say why.
		const sessionId = await terminalWithDefaults(mainWindow, {
			opencode: true,
		}).catch(() => terminalWithDefaults(mainWindow));
		const panel = terminalPanelForSession(mainWindow, sessionId);
		await runShellCommand(
			mainWindow,
			`clear; '${process.execPath}' '${script}' ${name}`,
			sessionId,
		);
		await expect
			.poll(() => terminalText(panel), { timeout: 60_000 })
			.toContain(`CREATED ${name}`);
		await runShellCommand(mainWindow, 'clear; opencode', sessionId);
		await expect
			.poll(() => terminalText(panel), { timeout: 60_000 })
			.toMatch(/FAKE-OPENCODE ARGS:\[.*\] WORKFLOW:\[.*\]/u);
		const match = /FAKE-OPENCODE ARGS:\[(.*?)\] WORKFLOW:\[(.*?)\]/u.exec(
			await terminalText(panel),
		);
		seen.push({ name, args: match?.[1] ?? '', workflow: match?.[2] ?? '' });
	}
	// Each terminal's opencode reads its own workflow, not the first one's.
	expect(seen.map((run) => run.workflow)).toEqual(seen.map((run) => run.name));
	expect(seen.map((run) => run.args)).toEqual(['--standalone', '--standalone']);
});
