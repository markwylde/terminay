import { type ChildProcess, execFile, spawn } from 'node:child_process';
import {
	appendFile,
	mkdir,
	readFile,
	realpath,
	writeFile,
} from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import {
	createAntigravityFixtureDriver,
	createClaudeFixtureDriver,
	createOpenCodeFixtureDriver,
} from '@markwylde/all-your-agents/testing';
import type { Page } from '@playwright/test';
import {
	agentFixtureAntigravityHome,
	agentFixtureClaudeHome,
	agentFixtureOpenCodeDataDir,
	expect,
	test,
} from './fixtures';
import { sendAppCommand } from './support/app';
import { createStartedProject } from './support/project-start';
import { typeInVisibleTerminal } from './support/terminal-input';
import { settledTerminalSessionId } from './support/terminal-session';
import { selectSidebarGroup, setProjectRoot } from './support/ui';

const execFileAsync = promisify(execFile);

// Claude Code keys its live index by UUID session ids.
const freshId = '11111111-1111-4111-8111-111111111111';
const resumedId = '22222222-2222-4222-8222-222222222222';
const subdirectoryId = '33333333-3333-4333-8333-333333333333';
const worktreeId = '44444444-4444-4444-8444-444444444444';
const unrelatedId = '55555555-5555-4555-8555-555555555555';

async function activeSessionId(page: Page): Promise<string> {
	return await settledTerminalSessionId(
		page.locator('.project-workspace--active .terminal-panel:visible').first(),
	);
}

async function newTerminal(page: Page): Promise<string> {
	const previous = await activeSessionId(page);
	await sendAppCommand(page, 'new-terminal');
	let created = previous;
	await expect
		.poll(async () => {
			created = await activeSessionId(page);
			return created;
		})
		.not.toBe(previous);
	return created;
}

/**
 * Start a real long-lived process inside the focused terminal and return its
 * pid and start time. The process is a descendant of the terminal's PTY, so
 * binding it to that terminal is decided by the operating system's process
 * tree, not by a claim in a fixture.
 */
async function runAgentProcessInTerminal(
	page: Page,
	pidFile: string,
): Promise<{ pid: number; startedAt: number }> {
	await typeInVisibleTerminal(
		page,
		`sh -c 'echo $$ > ${pidFile}; exec sleep 600'\n`,
	);
	let pid = 0;
	await expect
		.poll(async () => {
			pid = Number((await readFile(pidFile, 'utf8').catch(() => '')).trim());
			return pid;
		})
		.toBeGreaterThan(0);
	return { pid, startedAt: Date.now() };
}

/**
 * Start a real process inside the focused terminal that holds an Antigravity
 * presence lock open, as agy does, and return its pid. agy binds a
 * conversation to the one live process holding its lock.
 */
async function holdAntigravityLockInTerminal(
	page: Page,
	lockPath: string,
	pidFile: string,
): Promise<number> {
	await typeInVisibleTerminal(
		page,
		`sh -c 'echo $$ > ${pidFile}; exec 3>>"${lockPath}"; exec sleep 600'\n`,
	);
	let pid = 0;
	await expect
		.poll(async () => {
			pid = Number((await readFile(pidFile, 'utf8').catch(() => '')).trim());
			return pid;
		})
		.toBeGreaterThan(0);
	return pid;
}

/**
 * Start a stand-in OpenCode TUI inside the focused terminal: a real process
 * that holds OpenCode's log open, as the TUI does, and writes each line
 * appended to `commandsFile` to its terminal as an OSC 7501 record. Returns
 * its pid and a function that makes it write a record.
 */
async function runOpenCodeTuiInTerminal(
	page: Page,
	tempDir: string,
	name: string,
	logPath: string,
): Promise<{ pid: number; report: (payload: string) => Promise<void> }> {
	const pidFile = path.join(tempDir, `${name}.pid`);
	const commands = path.join(tempDir, `${name}.records`);
	const script = path.join(tempDir, `${name}.sh`);
	await writeFile(commands, '');
	// Only the outer shell holds the log; the pipeline closes its copy.
	await writeFile(
		script,
		[
			'echo $$ > "$1"',
			'exec 3>>"$2"',
			`tail -n +1 -f "$3" 3>&- | (exec 3>&-; while IFS= read -r line; do printf '\\033]7501;%s\\033\\\\' "$line"; done)`,
			'',
		].join('\n'),
	);
	await typeInVisibleTerminal(
		page,
		`sh ${script} ${pidFile} ${logPath} ${commands}\n`,
	);
	let pid = 0;
	await expect
		.poll(async () => {
			pid = Number((await readFile(pidFile, 'utf8').catch(() => '')).trim());
			return pid;
		})
		.toBeGreaterThan(0);
	return {
		pid,
		report: (payload) => appendFile(commands, `${payload}\n`),
	};
}

/** A real process Terminay did not start: an agent in another terminal app. */
function runExternalAgentProcess(processes: ChildProcess[]): {
	pid: number;
	startedAt: number;
} {
	const child = spawn('sleep', ['600'], { stdio: 'ignore' });
	processes.push(child);
	if (child.pid === undefined)
		throw new Error('external process did not start');
	return { pid: child.pid, startedAt: Date.now() };
}

/** Claude's project-directory encoding: every non-alphanumeric becomes '-'. */
function claudeProjectDirectory(home: string, cwd: string): string {
	return path.join(home, 'projects', cwd.replace(/[^A-Za-z0-9]/gu, '-'));
}

// @covers agent-provider-conformance: Running end-to-end proof of the Agents pane
test('the built-in agents extension scopes live Claude Code sessions to the project and its worktrees', async ({
	mainWindow,
	tempDir,
	createWorkspace,
}) => {
	const processes: ChildProcess[] = [];
	try {
		const workspace = await createWorkspace({
			name: 'agents-project',
			seed: { directories: ['src'] },
		});
		const projectRoot = await realpath(workspace.rootDir);
		const worktree = path.join(
			await realpath(tempDir),
			'agents-linked-worktree',
		);
		const unrelated = path.join(await realpath(tempDir), 'agents-unrelated');
		await mkdir(unrelated, { recursive: true });
		const git = (...args: string[]) =>
			execFileAsync('git', args, { cwd: projectRoot });
		await git('init', '-q');
		await git(
			'-c',
			'user.email=e2e@terminay.test',
			'-c',
			'user.name=E2E',
			'commit',
			'-q',
			'--allow-empty',
			'-m',
			'root',
		);
		await git('worktree', 'add', '-q', '-b', 'agents-worktree', worktree);
		await setProjectRoot(mainWindow, projectRoot);

		const home = agentFixtureClaudeHome(tempDir);
		await selectSidebarGroup(mainWindow, 'agents');
		const rows = mainWindow.locator('.agents-sidebar__tree-item');
		const row = (title: string) => rows.filter({ hasText: title });

		// Terminal 1: a fresh session, bound to the terminal whose PTY owns it.
		const firstTerminal = await activeSessionId(mainWindow);
		const fresh = await runAgentProcessInTerminal(
			mainWindow,
			path.join(tempDir, 'fresh.pid'),
		);
		await createClaudeFixtureDriver(home, fresh.startedAt).createLiveSession({
			id: freshId,
			pid: fresh.pid,
			cwd: projectRoot,
			status: 'busy',
			title: 'Fresh terminal agent',
		});
		await expect(row('Fresh terminal agent')).toBeVisible({ timeout: 15_000 });
		await expect(row('Fresh terminal agent')).not.toHaveAttribute(
			'data-agent-external',
			'true',
		);
		await expect(
			row('Fresh terminal agent').locator(
				'.agent-status-indicator[data-agent-state="working"]',
			),
		).toBeVisible();

		// Terminal 2: the same harness resumes an earlier conversation. Its
		// journal already exists, so the library opens rather than creates it.
		const secondTerminal = await newTerminal(mainWindow);
		expect(secondTerminal).not.toBe(firstTerminal);
		const journalDirectory = claudeProjectDirectory(home, projectRoot);
		await mkdir(journalDirectory, { recursive: true });
		await writeFile(
			path.join(journalDirectory, `${resumedId}.jsonl`),
			`${JSON.stringify({ type: 'user', sessionId: resumedId, cwd: projectRoot, message: { content: 'earlier work' } })}\n`,
		);
		const resumed = await runAgentProcessInTerminal(
			mainWindow,
			path.join(tempDir, 'resumed.pid'),
		);
		await createClaudeFixtureDriver(home, resumed.startedAt).createLiveSession({
			id: resumedId,
			pid: resumed.pid,
			cwd: projectRoot,
			status: 'idle',
			title: 'Resumed terminal agent',
		});
		await expect(row('Resumed terminal agent')).toBeVisible({
			timeout: 15_000,
		});
		await expect(row('Fresh terminal agent')).toBeVisible();

		// Clicking a bound row focuses the terminal that owns the agent.
		await row('Fresh terminal agent')
			.locator('.agents-sidebar__row')
			.first()
			.click();
		await expect.poll(() => activeSessionId(mainWindow)).toBe(firstTerminal);

		// Outside Terminay: a subdirectory of the project and a linked worktree
		// outside the root both belong to the project and read External.
		const subdirectory = runExternalAgentProcess(processes);
		await createClaudeFixtureDriver(
			home,
			subdirectory.startedAt,
		).createLiveSession({
			id: subdirectoryId,
			pid: subdirectory.pid,
			cwd: path.join(projectRoot, 'src'),
			status: 'waiting',
			title: 'Subdirectory external agent',
		});
		const linked = runExternalAgentProcess(processes);
		await createClaudeFixtureDriver(home, linked.startedAt).createLiveSession({
			id: worktreeId,
			pid: linked.pid,
			cwd: worktree,
			status: 'busy',
			title: 'Worktree external agent',
		});
		// An agent in an unrelated directory is never this project's.
		const stranger = runExternalAgentProcess(processes);
		await createClaudeFixtureDriver(home, stranger.startedAt).createLiveSession(
			{
				id: unrelatedId,
				pid: stranger.pid,
				cwd: unrelated,
				status: 'busy',
				title: 'Unrelated external agent',
			},
		);

		for (const title of [
			'Subdirectory external agent',
			'Worktree external agent',
		]) {
			await expect(row(title)).toBeVisible({ timeout: 15_000 });
			await expect(row(title).locator('.agents-sidebar__external')).toHaveText(
				'External',
			);
		}
		// External rows are inert: clicking one leaves the focused terminal alone.
		await row('Worktree external agent')
			.locator('.agents-sidebar__row')
			.first()
			.click({ force: true });
		await expect.poll(() => activeSessionId(mainWindow)).toBe(firstTerminal);
		await expect(row('Unrelated external agent')).toHaveCount(0);
		await expect(rows).toHaveCount(4);

		// When the external process exits, its row goes with it.
		processes[1]?.kill('SIGKILL');
		await expect(row('Worktree external agent')).toHaveCount(0, {
			timeout: 15_000,
		});
		await expect(rows).toHaveCount(3);
	} finally {
		for (const child of processes) child.kill('SIGKILL');
	}
});

// @covers agent-provider-conformance: Running end-to-end proof of the Agents pane
test('the built-in agents extension scopes live Antigravity sessions to the project and its worktrees', async ({
	mainWindow,
	tempDir,
	createWorkspace,
}, testInfo) => {
	const agy = createAntigravityFixtureDriver(
		agentFixtureAntigravityHome(tempDir),
	);
	try {
		const workspace = await createWorkspace({
			name: 'antigravity-project',
			seed: { directories: ['src'] },
		});
		const projectRoot = await realpath(workspace.rootDir);
		const worktree = path.join(
			await realpath(tempDir),
			'antigravity-linked-worktree',
		);
		const unrelated = path.join(
			await realpath(tempDir),
			'antigravity-unrelated',
		);
		await mkdir(unrelated, { recursive: true });
		const git = (...args: string[]) =>
			execFileAsync('git', args, { cwd: projectRoot });
		await git('init', '-q');
		await git(
			'-c',
			'user.email=e2e@terminay.test',
			'-c',
			'user.name=E2E',
			'commit',
			'-q',
			'--allow-empty',
			'-m',
			'root',
		);
		await git('worktree', 'add', '-q', '-b', 'antigravity-worktree', worktree);
		await setProjectRoot(mainWindow, projectRoot);

		await selectSidebarGroup(mainWindow, 'agents');
		const rows = mainWindow.locator('.agents-sidebar__tree-item');
		const row = (title: string) => rows.filter({ hasText: title });

		// Leave an earlier conversation in the provider home before either
		// terminal starts, then resume it beside a separate live conversation.
		const earlier = await agy.spawnHolder(resumedId);
		await agy.createLiveSession({
			id: resumedId,
			pid: earlier.pid,
			cwd: projectRoot,
			status: 'idle',
			title: 'Earlier Antigravity conversation',
		});
		await earlier.stop();
		await agy.remove(resumedId);
		await expect(row('Earlier Antigravity conversation')).toHaveCount(0);

		// A session owned by a process inside a Terminay terminal binds to it.
		const terminal = await activeSessionId(mainWindow);
		const boundPid = await holdAntigravityLockInTerminal(
			mainWindow,
			await agy.prepareLock(freshId),
			path.join(tempDir, 'antigravity-bound.pid'),
		);
		await agy.createLiveSession({
			id: freshId,
			pid: boundPid,
			cwd: projectRoot,
			status: 'busy',
			title: 'Bound Antigravity agent',
		});
		await expect(row('Bound Antigravity agent')).toBeVisible({
			timeout: 15_000,
		});
		await expect(row('Bound Antigravity agent')).not.toHaveAttribute(
			'data-agent-external',
			'true',
		);
		await expect(
			row('Bound Antigravity agent').locator(
				'.agent-status-indicator[data-agent-state="working"]',
			),
		).toBeVisible();

		const secondTerminal = await newTerminal(mainWindow);
		const resumedPid = await holdAntigravityLockInTerminal(
			mainWindow,
			await agy.prepareLock(resumedId),
			path.join(tempDir, 'antigravity-resumed.pid'),
		);
		await agy.createLiveSession({
			id: resumedId,
			pid: resumedPid,
			cwd: projectRoot,
			status: 'idle',
			title: 'Resumed Antigravity agent',
		});
		await expect(row('Resumed Antigravity agent')).toBeVisible({
			timeout: 15_000,
		});
		await expect(row('Resumed Antigravity agent')).not.toHaveAttribute(
			'data-agent-external',
			'true',
		);
		await expect(row('Bound Antigravity agent')).toBeVisible();
		await expect(row('Earlier Antigravity conversation')).toHaveCount(0);
		await row('Bound Antigravity agent')
			.locator('.agents-sidebar__row')
			.first()
			.click();
		await expect.poll(() => activeSessionId(mainWindow)).toBe(terminal);
		await row('Resumed Antigravity agent')
			.locator('.agents-sidebar__row')
			.first()
			.click();
		await expect.poll(() => activeSessionId(mainWindow)).toBe(secondTerminal);

		// Outside Terminay: a project subdirectory and a linked worktree belong
		// to the project and read External; an unrelated directory does not.
		const external = async (id: string, cwd: string, title: string) => {
			const holder = await agy.spawnHolder(id);
			await agy.createLiveSession({
				id,
				pid: holder.pid,
				cwd,
				status: 'busy',
				title,
			});
			return holder;
		};
		await external(
			subdirectoryId,
			path.join(projectRoot, 'src'),
			'Subdirectory Antigravity agent',
		);
		const linked = await external(
			worktreeId,
			worktree,
			'Worktree Antigravity agent',
		);
		await external(unrelatedId, unrelated, 'Unrelated Antigravity agent');

		for (const title of [
			'Subdirectory Antigravity agent',
			'Worktree Antigravity agent',
		]) {
			await expect(row(title)).toBeVisible({ timeout: 15_000 });
			await expect(row(title).locator('.agents-sidebar__external')).toHaveText(
				'External',
			);
		}
		await expect(row('Unrelated Antigravity agent')).toHaveCount(0);
		await expect(rows).toHaveCount(4);
		await mainWindow.screenshot({
			path: testInfo.outputPath('screenshots', 'agents-pane-antigravity.png'),
		});

		// Clicking the bound row focuses the terminal that owns the agent.
		await row('Bound Antigravity agent')
			.locator('.agents-sidebar__row')
			.first()
			.click();
		await expect.poll(() => activeSessionId(mainWindow)).toBe(terminal);

		// When the process holding the lock exits, the row goes with it.
		await linked.stop();
		await expect(row('Worktree Antigravity agent')).toHaveCount(0, {
			timeout: 15_000,
		});
		await expect(rows).toHaveCount(3);
	} finally {
		await agy.dispose();
	}
});

// @covers agent-provider-conformance: Running end-to-end proof of the Agents pane
test('the built-in agents extension binds OpenCode sessions through the records its TUI writes to the terminal', async ({
	mainWindow,
	tempDir,
	createWorkspace,
}, testInfo) => {
	const opencode = createOpenCodeFixtureDriver({
		dataDir: agentFixtureOpenCodeDataDir(tempDir),
	});
	await opencode.init();
	const log = await opencode.prepareLog();
	const workspace = await createWorkspace({
		name: 'opencode-project',
		seed: { directories: ['src'] },
	});
	const projectRoot = await realpath(workspace.rootDir);
	const worktree = path.join(await realpath(tempDir), 'opencode-worktree');
	const git = (...args: string[]) =>
		execFileAsync('git', args, { cwd: projectRoot });
	await git('init', '-q');
	await git(
		'-c',
		'user.email=e2e@terminay.test',
		'-c',
		'user.name=E2E',
		'commit',
		'-q',
		'--allow-empty',
		'-m',
		'root',
	);
	await git('worktree', 'add', '-q', '-b', 'opencode-worktree', worktree);
	await setProjectRoot(mainWindow, projectRoot);

	await selectSidebarGroup(mainWindow, 'agents');
	const rows = mainWindow.locator('.agents-sidebar__tree-item');
	const row = (title: string) => rows.filter({ hasText: title });
	const working = (title: string) =>
		row(title).locator('.agent-status-indicator[data-agent-state="working"]');

	// An earlier session in the database that no terminal names is not live.
	const earlier = await opencode.createSession({
		cwd: projectRoot,
		title: 'Earlier OpenCode session',
	});

	// A session named by the TUI in a terminal binds to that terminal.
	const terminal = await activeSessionId(mainWindow);
	const bound = await opencode.createSession({
		cwd: projectRoot,
		title: 'Bound OpenCode agent',
	});
	const tui = await runOpenCodeTuiInTerminal(mainWindow, tempDir, 'oc-1', log);
	await opencode.startTurn(bound, 'go');
	const boundRecords = opencode.payloads(bound);
	await tui.report(boundRecords.rootWorking);
	await tui.report(boundRecords.working);
	await expect(row('Bound OpenCode agent')).toBeVisible({ timeout: 15_000 });
	await expect(row('Bound OpenCode agent')).not.toHaveAttribute(
		'data-agent-external',
		'true',
	);
	await expect(working('Bound OpenCode agent')).toBeVisible();

	// Sessions in a subdirectory and in a linked worktree, each named in a
	// terminal of its own, bind to those terminals.
	const named = async (name: string, cwd: string, title: string) => {
		const created = await newTerminal(mainWindow);
		const id = await opencode.createSession({ cwd, title });
		const stand = await runOpenCodeTuiInTerminal(
			mainWindow,
			tempDir,
			name,
			log,
		);
		await opencode.startTurn(id, 'go');
		const records = opencode.payloads(id);
		await stand.report(records.rootWorking);
		await stand.report(records.working);
		await expect(row(title)).toBeVisible({ timeout: 15_000 });
		await expect(row(title)).not.toHaveAttribute('data-agent-external', 'true');
		return created;
	};
	const subdirectoryTerminal = await named(
		'oc-2',
		path.join(projectRoot, 'src'),
		'Subdirectory OpenCode agent',
	);
	await named('oc-3', worktree, 'Worktree OpenCode agent');
	await expect(row('Earlier OpenCode session')).toHaveCount(0);
	await expect(rows).toHaveCount(3);
	await mainWindow.screenshot({
		path: testInfo.outputPath('screenshots', 'agents-pane-opencode.png'),
	});

	// Clicking a row focuses the terminal whose TUI named the session.
	await row('Bound OpenCode agent')
		.locator('.agents-sidebar__row')
		.first()
		.click();
	await expect.poll(() => activeSessionId(mainWindow)).toBe(terminal);
	await row('Subdirectory OpenCode agent')
		.locator('.agents-sidebar__row')
		.first()
		.click();
	await expect
		.poll(() => activeSessionId(mainWindow))
		.toBe(subdirectoryTerminal);

	// The earlier session, reopened from a new terminal beside the live one,
	// binds there; the live terminal's row is unchanged.
	const resumedTerminal = await newTerminal(mainWindow);
	const resumedTui = await runOpenCodeTuiInTerminal(
		mainWindow,
		tempDir,
		'oc-4',
		log,
	);
	await opencode.startTurn(earlier, 'again');
	const earlierRecords = opencode.payloads(earlier);
	await resumedTui.report(earlierRecords.rootWorking);
	await resumedTui.report(earlierRecords.working);
	await expect(row('Earlier OpenCode session')).toBeVisible({
		timeout: 15_000,
	});
	await expect(row('Earlier OpenCode session')).not.toHaveAttribute(
		'data-agent-external',
		'true',
	);
	await expect(working('Bound OpenCode agent')).toBeVisible();
	await expect(rows).toHaveCount(4);
	await row('Earlier OpenCode session')
		.locator('.agents-sidebar__row')
		.first()
		.click();
	await expect.poll(() => activeSessionId(mainWindow)).toBe(resumedTerminal);
	await row('Bound OpenCode agent')
		.locator('.agents-sidebar__row')
		.first()
		.click();
	await expect.poll(() => activeSessionId(mainWindow)).toBe(terminal);

	// A session named in a terminal of another project, outside this one,
	// belongs to that project only (its terminal's project and its cwd's).
	const unrelated = path.join(await realpath(tempDir), 'opencode-unrelated');
	await mkdir(unrelated, { recursive: true });
	await createStartedProject(mainWindow, { folder: unrelated });
	const elsewhere = await opencode.createSession({
		cwd: unrelated,
		title: 'Other project OpenCode agent',
	});
	const elsewhereTui = await runOpenCodeTuiInTerminal(
		mainWindow,
		tempDir,
		'oc-5',
		log,
	);
	await opencode.startTurn(elsewhere, 'go');
	const elsewhereRecords = opencode.payloads(elsewhere);
	await elsewhereTui.report(elsewhereRecords.rootWorking);
	await elsewhereTui.report(elsewhereRecords.working);
	await selectSidebarGroup(mainWindow, 'agents');
	// Live in its own project, so its absence below is scoping, not timing.
	await expect(row('Other project OpenCode agent')).toBeVisible({
		timeout: 15_000,
	});
	const thisProject = mainWindow.locator('.project-tab').first();
	await thisProject.click();
	await expect(thisProject).toHaveClass(/project-tab--active/);
	await selectSidebarGroup(mainWindow, 'agents');
	await expect(row('Bound OpenCode agent')).toBeVisible();
	await expect(row('Other project OpenCode agent')).toHaveCount(0);
	await expect(rows).toHaveCount(4);

	// The turn ends: the session stays, no longer working.
	await opencode.reply(bound, 'done');
	await opencode.endTurn(bound);
	await tui.report(boundRecords.cleared);
	await expect(working('Bound OpenCode agent')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(row('Bound OpenCode agent')).toBeVisible();

	// The TUI exits: its session goes.
	await tui.report(boundRecords.exit);
	await expect(row('Bound OpenCode agent')).toHaveCount(0, {
		timeout: 15_000,
	});
	await expect(rows).toHaveCount(3);
});
