import { chmod, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from './fixtures';
import { mcpFrom } from './support/mcp-request';
import { createStartedProject } from './support/project-start';
import {
	activeTerminalSessionId,
	terminalPanelForSession,
} from './support/terminal-session';

/**
 * `open_file` shows any file the agent names, wherever it is (#1289): a
 * project with no root, or a path outside the root, still displays the file,
 * and a file that cannot load is reported as a failure rather than opened.
 */

/** A 160x160 picture, large enough to see in a screenshot. */
const PIXEL_PNG = Buffer.from(
	[
		'iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAIAAAAErfB6AAAC7klEQVR42u3dy2lcQRAF0A5H4XitSByT1w7CQXjtOGwwDEJC',
		'I+bT9esDd19wDzPMvFd0r5dfP2RwlgoAC2ABLIAFsAAWwIAFsAAWwAJYAAtgwAJYAAtgASyAP8/3b7+v5M/rz+sB3Ez0VuBh',
		'3usQ17uBu0v3A/7X9X20DwJf5gLeSPu26CzgXsyrkWsp4C7SqxdtQeDizKudbk3gssarF21l4JrMqxdtfeBqzKudbgvgOsar',
		'nW4X4CLGqxdtL+AKzKudbjvgXOPVTrcjcKLxaqfbFDjrdUUOcG7RiXOPAK5QdOLc4cB1ik6cOxZ4EtKDcwcCD/sUPj53FPC8',
		'r9ku75JX1j8iwDHGgAEfs5UxchtkZT2uAhxjvLIeRgKOMQYM+Ly9qkn7XIAB73kVCDjGeL0kvegFHGMMGPDBq68DVm4BAwYM',
		'ePDyevelecCA96zBAo4xfhowpKfPBQw4CtjX7Ka5gAEDBtzrxLnTfoEDBgwYMGDAgI8E9rgxYC5gwIABAwYMGDBgwIABAwYM',
		'GDDgJwBDKn6QKWDAgAEDBgwYMGDAgAEDBgwYMGDAZwCfc7lV00u1AAMGDBgwYMBtgU+4Irbv1bSAAQMG7Jws52RZunNOFuDK',
		'wLcaAw7QBQx4mzHgAF3AgAEDvs8YcIAuYMDbjAEH6G68uxDwHXM7XU4JeDjwl8aAA3QBA95mDDhAdzvwFWPAAboRwJ8ZAw7Q',
		'BQx4mzHgAN044I/GgGNqjwN+t5h3+NJdWOehwG+NTwaOLDwa+GJ8LHBw2wnA/43PBI6vOgf4kVNM+wKn9JwGfNpJtVklZwKf',
		'c6lWYsPJwCdcTZtbbz7w4KX5CsVWAZ63cluk1ULAkzYy61RaC3jAPle1MisCN90GqVljXeBe2yBlOywN3OJdcvH2GgB/lK4A',
		'3KW0TsAX5lzgXnX1A846Ya9pS42B75M+xHUU8E3e40XnAwtgwAJYAAtgASyABTBgASyABbAAFsACWAADFsACWNLyF3mjzDtO',
		'CQ9+AAAAAElFTkSuQmCC',
	].join(''),
	'base64',
);

const activeFileTab = (page: import('@playwright/test').Page, name: string) =>
	page.locator('.project-workspace--active .dv-tab', { hasText: name });

// @covers mcp-workspace-view: Opening a file
// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
// @covers mcp-server: MCP security and privacy boundaries
test('open_file shows an image outside the project root, even in a project with no root', async ({
	mainWindow,
	tempDir,
	userDataDir,
}, testInfo) => {
	test.setTimeout(180_000);
	const mcp = mcpFrom(mainWindow, userDataDir);
	const imageDir = path.join(tempDir, 'renders', 'run-42');
	await mkdir(imageDir, { recursive: true });
	const image = path.join(imageDir, 'image.png');
	await writeFile(image, PIXEL_PNG);

	// A project started in Home has no root folder, as in the report.
	await createStartedProject(mainWindow, 'home');
	const caller = await activeTerminalSessionId(mainWindow);
	const from = terminalPanelForSession(mainWindow, caller);
	const projects = await mcp(from, 'list_projects');
	expect(projects.ok).toBe(true);
	const listed = (projects.result as { projects: { root: string | null }[] }).projects;
	expect(listed.length).toBe(1);
	expect(listed[0]?.root).toBeNull();

	const opened = await mcp(from, 'open_file', { path: image });
	expect(opened.error?.message ?? null).toBeNull();
	expect(opened.ok).toBe(true);
	// The agent gets the tab, never the file or the grant that reads it.
	expect(JSON.stringify(opened)).not.toMatch(/grant/i);
	await expect(activeFileTab(mainWindow, 'image.png')).toBeVisible();
	await expect(
		mainWindow.getByRole('alert').filter({ hasText: 'Unable to load file' }),
	).toHaveCount(0);
	await expect(
		mainWindow.locator('.project-workspace--active .file-preview-image__asset'),
	).toBeVisible();
	await expect(
		mainWindow.locator('.project-workspace--active [data-file-panel-grant="read-only"]'),
	).toBeVisible();
	const shot = testInfo.outputPath('screenshots', 'open-file-rootless-image.png');
	await mainWindow.screenshot({ path: shot });
	await testInfo.attach('open-file-rootless-image', { path: shot, contentType: 'image/png' });

	// With no root there is nothing for a relative path to be relative to.
	// The image is in front now; the user goes back to the terminal.
	await mainWindow.locator('.project-workspace--active .terminal-tab-content').first().click();
	await expect(from).toBeVisible();
	const relative = await mcp(from, 'open_file', { path: 'image.png' });
	expect(relative.ok).toBe(false);
	expect(relative.error?.code).toBe('not_found');
});

// @covers mcp-workspace-view: A file outside the root opens through a read-only grant
test('open_file shows a file outside a rooted project', async ({
	createWorkspace,
	mainWindow,
	tempDir,
	userDataDir,
}) => {
	test.setTimeout(180_000);
	const mcp = mcpFrom(mainWindow, userDataDir);
	const outsideDir = path.join(tempDir, 'outside-the-root');
	await mkdir(outsideDir, { recursive: true });
	const outsideImage = path.join(outsideDir, 'outside.png');
	await writeFile(outsideImage, PIXEL_PNG);
	const workspace = await createWorkspace({ seed: { files: { 'notes.md': '# Notes\n' } } });
	await createStartedProject(mainWindow, { folder: workspace.rootDir });
	const caller = await activeTerminalSessionId(mainWindow);
	const from = terminalPanelForSession(mainWindow, caller);

	const outside = await mcp(from, 'open_file', { path: outsideImage });
	expect(outside.error?.message ?? null).toBeNull();
	expect(outside.ok).toBe(true);
	await expect(activeFileTab(mainWindow, 'outside.png')).toBeVisible();
	await expect(
		mainWindow.locator('.project-workspace--active .file-preview-image__asset'),
	).toBeVisible();
	await expect(
		mainWindow.locator('.project-workspace--active [data-file-panel-grant="read-only"]'),
	).toBeVisible();
});

// @covers mcp-workspace-view: A file that cannot load is not opened
test('open_file fails, and opens no tab, when the file cannot load', async ({
	createWorkspace,
	mainWindow,
	tempDir,
	userDataDir,
}) => {
	test.setTimeout(180_000);
	const mcp = mcpFrom(mainWindow, userDataDir);
	const outsideDir = path.join(tempDir, 'outside-the-root');
	await mkdir(outsideDir, { recursive: true });
	const workspace = await createWorkspace({ seed: { files: { 'notes.md': '# Notes\n' } } });
	await createStartedProject(mainWindow, { folder: workspace.rootDir });
	const caller = await activeTerminalSessionId(mainWindow);
	const from = terminalPanelForSession(mainWindow, caller);

	const unreadable = path.join(outsideDir, 'unreadable.png');
	await writeFile(unreadable, PIXEL_PNG);
	await chmod(unreadable, 0o000);
	try {
		// A file that is not there, cannot be read, or is a folder is not
		// reported as opened, inside the root or out of it; no tab is left
		// showing an error, and the agent cannot tell which it was.
		const messages = new Set<string>();
		for (const missing of ['missing.md', path.join(outsideDir, 'missing.png'), unreadable, outsideDir]) {
			const refused = await mcp(from, 'open_file', { path: missing });
			expect(refused.ok, missing).toBe(false);
			expect(refused.error?.code, missing).toBe('not_found');
			messages.add(refused.error?.message ?? '');
			await expect(activeFileTab(mainWindow, path.basename(missing))).toHaveCount(0);
		}
		expect([...messages]).toHaveLength(1);
		await expect(mainWindow.getByRole('alert').filter({ hasText: 'Unable to load file' })).toHaveCount(0);
	} finally {
		await chmod(unreadable, 0o600);
	}
});
