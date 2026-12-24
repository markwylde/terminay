import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { _electron as electron } from '@playwright/test';
import { expect, OWN_APP, test } from './fixtures';
import { readyAgentStatusSetting } from './support/settings';
import { sendAppCommand } from './support/app';
import { HELD_SERVER_CLOCK, INPUT_QUIET_MS, serverClock } from './support/server-clock';
import { runShellCommand } from './support/terminal-input';
import { settledTerminalSessionId } from './support/terminal-session';
import { openFileExplorer, selectSidebarGroup } from './support/ui';

async function getActiveSessionId(page: Page): Promise<string> {
	return await settledTerminalSessionId(
		page.locator('.terminal-panel:visible').first(),
	);
}

async function getActiveProjectId(page: Page): Promise<string> {
	const projectId = await page
		.locator('.project-tab--active')
		.getAttribute('data-project-id');
	if (!projectId) throw new Error('Active project id is unavailable');
	return projectId;
}

async function createTerminalAndGetActiveSessionId(
	page: Page,
): Promise<string> {
	const previousSessionId = await getActiveSessionId(page);
	await sendAppCommand(page, 'new-terminal');
	let createdSessionId = previousSessionId;
	await expect
		.poll(
			async () => {
				createdSessionId = await getActiveSessionId(page);
				return createdSessionId;
			},
			{
				message: 'the newly-created canonical terminal should become active',
			},
		)
		.not.toBe(previousSessionId);
	return createdSessionId;
}

type Snapshot = Record<string, unknown>;

/** Publish session snapshots through the server's session-source bridge. */
async function publish(page: Page, upserts: Snapshot[]): Promise<void> {
	const accepted = await page.evaluate(async (value) => {
		if (!window.terminayAgentStatusTest)
			throw new Error('Agent status test seam is unavailable');
		return await window.terminayAgentStatusTest.publishSessions({
			sourceId: 'com.terminay.e2e/agents',
			harnesses: [{ id: 'codex', displayName: 'Codex' }],
			publication: { upserts: value },
		});
	}, upserts);
	if (!accepted) throw new Error('Agent session publication was not accepted');
}

/**
 * A live session owned by a terminal's own PTY process, so the host binds it
 * to that terminal from the real process tree.
 */
async function sessionIn(
	page: Page,
	terminalSessionId: string,
	fields: Snapshot,
): Promise<Snapshot> {
	const pid = await page.evaluate(async (id) => {
		if (!window.terminayAgentStatusTest)
			throw new Error('Agent status test seam is unavailable');
		return await window.terminayAgentStatusTest.terminalShellPid(id);
	}, terminalSessionId);
	if (pid === null) throw new Error('Terminal shell pid is unavailable');
	return { harness: 'codex', pid, cwd: '/tmp', ...fields };
}

// @covers agent-status-and-sidebar: Provider-neutral canonical agent model
test('session status projects to the terminal indicator and Agents sidebar', async ({
	mainWindow,
}) => {
	const terminalSessionId =
		await createTerminalAndGetActiveSessionId(mainWindow);
	const agentTab = mainWindow
		.locator('.terminal-tab-content')
		.filter({ hasText: 'Terminal 2' });
	await mainWindow
		.locator('.terminal-tab-content')
		.filter({ hasText: 'Terminal 1' })
		.click();
	const root = await sessionIn(mainWindow, terminalSessionId, {
		id: 'codex-e2e-root',
		title: 'Implement the stable agent status flow',
		model: 'gpt-test-codex',
		status: 'running',
	});
	await publish(mainWindow, [root]);
	await selectSidebarGroup(mainWindow, 'agents');
	await expect(
		mainWindow.locator(
			'.agents-sidebar__tree-item .agent-status-indicator[data-agent-state="working"]',
		),
	).toBeVisible();
	// Active-tab indicators are on by default, for an agent as for a shell.
	await expect(
		agentTab.locator('.agent-status-indicator[data-agent-state="working"]'),
	).toBeVisible();
	await expect(mainWindow.locator('.agents-sidebar__name')).toContainText(
		'Implement the stable agent status flow',
	);
	await expect(mainWindow.locator('.agents-sidebar__metadata')).toContainText(
		'Terminal 2 · Codex · gpt-test-codex',
	);

	const reviewer = {
		id: 'reviewer-child',
		type: 'reviewer',
		title: 'reviewer',
		status: 'running',
	};
	await publish(mainWindow, [{ ...root, subagents: [reviewer] }]);
	const disclosure = mainWindow.getByRole('button', {
		name: 'Expand 1 subagent for Implement the stable agent status flow',
	});
	await disclosure.click();
	await expect(
		mainWindow.getByRole('button', { name: 'Focus reviewer terminal' }),
	).toBeVisible();

	await publish(mainWindow, [
		{ ...root, status: 'waiting', subagents: [reviewer] },
	]);
	await expect(
		agentTab.locator('.agent-status-indicator[data-agent-state="waiting"]'),
	).toBeVisible();
	await publish(mainWindow, [
		{
			...root,
			status: 'idle',
			lastTurn: 'completed',
			lastTurnEndedAt: Date.now(),
			subagents: [{ ...reviewer, status: 'completed' }],
		},
	]);
	await expect(
		agentTab.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toBeVisible();
});

test("clicking a done agent's tab returns it to idle everywhere", async ({
	mainWindow,
}) => {
	const terminalSessionId =
		await createTerminalAndGetActiveSessionId(mainWindow);
	const agentTab = mainWindow
		.locator('.terminal-tab-content')
		.filter({ hasText: 'Terminal 2' });
	await mainWindow
		.locator('.terminal-tab-content')
		.filter({ hasText: 'Terminal 1' })
		.click();
	const root = await sessionIn(mainWindow, terminalSessionId, {
		id: 'codex-e2e-viewed-root',
		title: 'Fix the flaky upload',
		status: 'running',
	});
	await publish(mainWindow, [root]);
	const finished = {
		...root,
		status: 'idle',
		lastTurn: 'completed',
		lastTurnEndedAt: Date.now(),
	};
	await publish(mainWindow, [finished]);
	await selectSidebarGroup(mainWindow, 'agents');
	const agentRow = mainWindow
		.locator('.agents-sidebar__tree-item')
		.filter({ hasText: 'Fix the flaky upload' });
	await expect(
		agentRow.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toBeVisible();
	await expect(
		agentTab.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toBeVisible();

	await agentTab.click();
	await expect(agentTab.locator('.agent-status-indicator')).toHaveCount(0);
	await expect(
		agentRow.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toHaveCount(0);

	// The source reporting the same finished turn again keeps it idle.
	await publish(mainWindow, [{ ...finished, title: 'Fix the flaky upload' }]);
	await expect(
		agentRow.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toHaveCount(0);
});

// @covers agent-status-and-sidebar: Concurrent agent terminals
test('a completed agent resumes working while a second running agent appears', async ({
	mainWindow,
}) => {
	const firstTerminalSessionId = await getActiveSessionId(mainWindow);
	const first = await sessionIn(mainWindow, firstTerminalSessionId, {
		id: 'codex-e2e-resumed-root',
		title: 'Web disconnect bug',
		status: 'running',
	});
	await publish(mainWindow, [first]);
	await publish(mainWindow, [
		{
			...first,
			status: 'idle',
			lastTurn: 'completed',
			lastTurnEndedAt: Date.now(),
		},
	]);
	await selectSidebarGroup(mainWindow, 'agents');
	const firstAgent = mainWindow
		.locator('.agents-sidebar__tree-item')
		.filter({ hasText: 'Web disconnect bug' });
	await expect(
		firstAgent.locator('.agent-status-indicator[data-agent-state="done"]'),
	).toBeVisible();
	await publish(mainWindow, [{ ...first, status: 'running' }]);
	await expect(
		firstAgent.locator('.agent-status-indicator[data-agent-state="working"]'),
	).toBeVisible();

	const secondTerminalSessionId =
		await createTerminalAndGetActiveSessionId(mainWindow);
	await publish(mainWindow, [
		await sessionIn(mainWindow, secondTerminalSessionId, {
			id: 'codex-e2e-concurrent-root',
			title: 'Agents not updating',
			status: 'running',
		}),
	]);

	const secondAgent = mainWindow
		.locator('.agents-sidebar__tree-item')
		.filter({ hasText: 'Agents not updating' });
	await expect(
		firstAgent.locator('.agent-status-indicator[data-agent-state="working"]'),
	).toBeVisible();
	await expect(
		secondAgent.locator('.agent-status-indicator[data-agent-state="working"]'),
	).toBeVisible();
});

// @covers agent-status-and-sidebar: External sessions
test("a detached server spawned from a terminal shows as external and leaves the tab's dot alone", { tag: HELD_SERVER_CLOCK }, async ({
	electronApp,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const clock = serverClock(electronApp);
	const terminalSessionId =
		await createTerminalAndGetActiveSessionId(mainWindow);
	const panel = mainWindow.locator(
		`[data-terminay-terminal-session-id="${terminalSessionId}"]`,
	);
	// A background job in the terminal (it keeps the terminal) spawns a
	// detached child: a descendant of the shell with no controlling terminal,
	// as the shared Codex server is.
	await runShellCommand(
		mainWindow,
		`node -e "const c=require('child_process').spawn('sleep',['600'],{detached:true,stdio:'ignore'});console.log('PIDS:'+process.pid+':'+c.pid+':');setInterval(()=>{},1e6)" & PS1='detached-shell-''idle> '`,
		terminalSessionId,
	);
	let pids: [number, number] | undefined;
	await expect
		.poll(
			async () => {
				const match = /PIDS:(\d+):(\d+):/u.exec(
					await panel.locator('.xterm-rows').innerText(),
				);
				pids = match ? [Number(match[1]), Number(match[2])] : undefined;
				return pids !== undefined;
			},
			{ timeout: 60_000 },
		)
		.toBe(true);
	const [job, server] = pids!;
	// The job and its detached child outlive a failed assertion unless killed.
	const stop = () => {
		for (const pid of [server, job])
			try {
				process.kill(pid, 'SIGKILL');
			} catch {
				/* already gone */
			}
	};
	try {
		const tab = mainWindow
			.locator('.terminal-tab-content')
			.filter({ hasText: 'Terminal 2' });
		// The prompt can return while the server still has an input-quiet
		// deadline. Let it expire while this terminal can acknowledge it.
		await expect(panel.locator('.xterm-rows')).toContainText('detached-shell-idle>', {
			timeout: 60_000,
		});
		await expect(panel.locator('.xterm-helper-textarea')).toBeFocused();
		const beforeQuiet = (await clock.activity(terminalSessionId))?.revision ?? 0;
		await clock.advance(INPUT_QUIET_MS);
		await expect.poll(async () => {
			const activity = await clock.activity(terminalSessionId);
			return {
				advanced: (activity?.revision ?? 0) > beforeQuiet,
				acknowledged: activity?.acknowledged,
				source: activity?.source,
				status: activity?.status,
			};
		}, { timeout: 60_000 }).toEqual({
			advanced: true,
			acknowledged: true,
			source: 'structured:acknowledge',
			status: 'idle',
		});
		await mainWindow
			.locator('.terminal-tab-content')
			.filter({ hasText: 'Terminal 1' })
			.click();

		// An unbound session shows only in a project that holds its directory.
		const base = { harness: 'codex', cwd: os.homedir(), status: 'running' };
		await publish(mainWindow, [
			{ ...base, id: 'detached-server', pid: server, title: 'Detached server' },
		]);
		await selectSidebarGroup(mainWindow, 'agents');
		const row = (title: string) =>
			mainWindow.locator('.agents-sidebar__row').filter({ hasText: title });
		await expect(row('Detached server')).toHaveAttribute(
			'data-agent-external',
			'true',
		);
		await expect(tab.locator('.agent-status-indicator')).toHaveCount(0);

		// The job that spawned it still has the terminal, so it binds.
		await publish(mainWindow, [
			{ ...base, id: 'detached-server', pid: server, title: 'Detached server' },
			{ ...base, id: 'terminal-job', pid: job, title: 'Terminal job' },
		]);
		await expect(row('Terminal job')).not.toHaveAttribute(
			'data-agent-external',
			'true',
		);
		await expect(
			tab.locator('.agent-status-indicator[data-agent-state="working"]'),
		).toBeVisible();
	} finally {
		stop();
	}
});

// @covers agent-status-and-sidebar: Agent status setting
test('agent integration setting disables and restores session status', async ({
	appHarness,
	mainWindow,
}) => {
	test.setTimeout(240_000);
	const ready = { timeout: 60_000 };
	const openAgentSettings = async () => {
		const page = await appHarness.openSettingsWindow({
			page: mainWindow,
			sectionId: 'agent-integration',
		});
		const { toggle, status } = await readyAgentStatusSetting(page);
		return { page, toggle, status };
	};

	const settings = await openAgentSettings();
	await expect(settings.toggle).toBeChecked();
	await settings.toggle.click();
	await expect(settings.toggle).not.toBeChecked();
	await expect(settings.status).toHaveText('Saved', ready);
	await settings.page.close();
	await openFileExplorer(mainWindow);
	await expect(mainWindow.getByRole('button', { name: /^Agents/ })).toHaveCount(
		0,
	);

	const restored = await openAgentSettings();
	// Prove that disabling persisted before asking to enable it. A blind
	// click on a still-loading default can disable the setting again.
	await expect(restored.toggle).not.toBeChecked();
	await restored.toggle.click();
	await expect(restored.toggle).toBeChecked();
	await expect(restored.status).toHaveText('Saved', ready);
	await restored.page.close();
	const sessionId = await getActiveSessionId(mainWindow);
	await publish(mainWindow, [
		await sessionIn(mainWindow, sessionId, {
			id: 'codex-restored',
			title: 'Agent integration restored',
			status: 'running',
		}),
	]);
	await selectSidebarGroup(mainWindow, 'agents');
	await expect(mainWindow.locator('.agents-sidebar__name')).toContainText(
		'Agent integration restored',
	);
});

// @covers agent-status-and-sidebar: Agent authority isolation between server instances
test('two live Desktop profiles keep Agents panes isolated', { tag: OWN_APP }, async ({
	mainWindow,
	appHarness,
}) => {
	const isolatedTempDir = await mkdtemp(
		path.join(os.tmpdir(), 'terminay-e2e-agents-isolated-'),
	);
	const isolatedUserDataDir = path.join(isolatedTempDir, 'user-data');
	const isolatedApp = await electron.launch({
		args: ['.'],
		env: {
			...process.env,
			CI: '1',
			ELECTRON_ENABLE_LOGGING: '1',
			TEMP: isolatedTempDir,
			TERMINAY_E2E_TEMP_DIR: isolatedTempDir,
			TERMINAY_TEST: '1',
			TERMINAY_USER_DATA_DIR: isolatedUserDataDir,
			TMP: isolatedTempDir,
			TMPDIR: isolatedTempDir,
		},
	});
	try {
		const isolatedWindow = await isolatedApp.firstWindow();
		await appHarness.prepareWindow(isolatedWindow);
		// Each new profile intentionally hydrates the same canonical initial
		// workspace identities. The profiles' server/process authorities differ,
		// but their visible project and terminal labels and their opaque ids match.
		const firstProjectId = await getActiveProjectId(mainWindow);
		const secondProjectId = await getActiveProjectId(isolatedWindow);
		const firstSessionId = await getActiveSessionId(mainWindow);
		const secondSessionId = await getActiveSessionId(isolatedWindow);
		expect(firstProjectId).toBe('default');
		expect(secondProjectId).toBe(firstProjectId);
		expect(firstSessionId).toBe('default');
		expect(secondSessionId).toBe(firstSessionId);
		const sessionId = 'codex-identical-provider-session';
		await publish(mainWindow, [
			await sessionIn(mainWindow, firstSessionId, {
				id: sessionId,
				title: 'Profile A agent',
				status: 'running',
				subagents: [
					{
						id: 'profile-a-child',
						type: 'profile-a-child',
						title: 'profile-a-child',
						status: 'running',
					},
				],
			}),
		]);
		await publish(isolatedWindow, [
			await sessionIn(isolatedWindow, secondSessionId, {
				id: sessionId,
				title: 'Profile B agent',
				status: 'running',
				subagents: [
					{
						id: 'profile-b-child',
						type: 'profile-b-child',
						title: 'profile-b-child',
						status: 'running',
					},
				],
			}),
		]);
		await selectSidebarGroup(mainWindow, 'agents');
		await selectSidebarGroup(isolatedWindow, 'agents');
		await expect(mainWindow.locator('.agents-sidebar__name')).toContainText(
			'Profile A agent',
		);
		await expect(mainWindow.locator('.agents-sidebar__name')).not.toContainText(
			'Profile B agent',
		);
		await expect(isolatedWindow.locator('.agents-sidebar__name')).toContainText(
			'Profile B agent',
		);
		await expect(
			isolatedWindow.locator('.agents-sidebar__name'),
		).not.toContainText('Profile A agent');
		await mainWindow
			.getByRole('button', { name: 'Expand 1 subagent for Profile A agent' })
			.click();
		await isolatedWindow
			.getByRole('button', { name: 'Expand 1 subagent for Profile B agent' })
			.click();
		await expect(
			mainWindow.getByRole('button', {
				name: 'Focus profile-a-child terminal',
			}),
		).toBeVisible();
		await expect(
			mainWindow.getByRole('button', {
				name: 'Focus profile-b-child terminal',
			}),
		).toHaveCount(0);
		await expect(
			isolatedWindow.getByRole('button', {
				name: 'Focus profile-b-child terminal',
			}),
		).toBeVisible();
		await expect(
			isolatedWindow.getByRole('button', {
				name: 'Focus profile-a-child terminal',
			}),
		).toHaveCount(0);
	} finally {
		await isolatedApp.close();
		await rm(isolatedTempDir, { recursive: true, force: true });
	}
});
