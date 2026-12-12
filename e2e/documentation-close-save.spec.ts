import { stat } from 'node:fs/promises';
import type { ElectronApplication } from '@playwright/test';
import { expect, test } from './fixtures';
import { openDocumentationSidebar, setProjectRoot } from './support/ui';

// Larger than the 8 KiB the server samples to describe a file, so the
// description and the content read can be told apart by their length.
const document = `# Keep me\n\n${'The author wrote this paragraph and it must survive.\n\n'.repeat(400)}`;
const PREVIEW_SAMPLE_BYTES = 8 * 1024;

type ContentReadFault = 'fail' | 'hold';

/**
 * Makes the server's whole-content reads of `fileName` fail, or hang until
 * released, as a dropped or slow connection would, while the short read that
 * describes the file still succeeds. The embedded server reads files in the
 * Electron main process.
 */
async function faultContentReads(
	electronApp: ElectronApplication,
	fileName: string,
	fault: ContentReadFault,
): Promise<void> {
	await electronApp.evaluate(
		(_electron, { fileName, fault, sampleBytes }) => {
			// biome-ignore lint/suspicious/noExplicitAny: test-only main-process hook
			const state = globalThis as any;
			state.__terminayContentReadFault = { fileName, fault, held: [] };
			if (state.__terminayOriginalOpen !== undefined) return;
			const fsPromises = process.getBuiltinModule('node:fs/promises');
			const original = fsPromises.open;
			state.__terminayOriginalOpen = original;
			// biome-ignore lint/suspicious/noExplicitAny: wraps a Node API
			(fsPromises as any).open = async (path: any, ...rest: any[]) => {
				const handle = await original(path, ...rest);
				const active = state.__terminayContentReadFault;
				if (active === undefined || !String(path).endsWith(`/${active.fileName}`))
					return handle;
				const read = handle.read.bind(handle);
				// biome-ignore lint/suspicious/noExplicitAny: wraps a Node API
				(handle as any).read = async (...args: any[]) => {
					const length = typeof args[2] === 'number' ? args[2] : 0;
					if (length > sampleBytes) {
						if (active.fault === 'fail')
							throw Object.assign(new Error('EACCES: permission denied, read'), {
								code: 'EACCES',
							});
						await new Promise((resolve) => active.held.push(resolve));
					}
					return read(...args);
				};
				return handle;
			};
			process.getBuiltinModule('node:module').syncBuiltinESMExports();
		},
		{ fileName, fault, sampleBytes: PREVIEW_SAMPLE_BYTES },
	);
}

async function clearContentReadFault(electronApp: ElectronApplication): Promise<void> {
	await electronApp.evaluate(() => {
		// biome-ignore lint/suspicious/noExplicitAny: test-only main-process hook
		const state = globalThis as any;
		const active = state.__terminayContentReadFault;
		state.__terminayContentReadFault = undefined;
		for (const release of active?.held ?? []) release();
	});
}

for (const fault of ['fail', 'hold'] as const) {
	// @covers documentation-sidebar-and-editor: Document view saves only loaded content
	test(`closing a Document whose content read ${fault === 'fail' ? 'failed' : 'has not finished'} leaves the file on disk as it was`, async ({
		createWorkspace,
		electronApp,
		mainWindow,
	}) => {
		const workspace = await createWorkspace({
			name: `documentation-close-content-${fault}`,
			seed: { files: { 'README.md': document } },
		});
		await setProjectRoot(mainWindow, workspace.rootDir);
		await openDocumentationSidebar(mainWindow);
		const readme = mainWindow.getByRole('treeitem', { name: /^Readme$/i });
		await expect(readme).toBeVisible();

		await faultContentReads(electronApp, 'README.md', fault);
		try {
			await readme.click();
			// The panel knows the file and is on the Document view (or reports
			// the failed read), but its content never arrived.
			const panel = mainWindow.locator('.file-panel');
			await expect(
				panel
					.getByRole('tab', { name: 'Document', selected: true })
					.or(panel.locator('[role="alert"]'))
					.first(),
			).toBeVisible();
			await mainWindow.getByLabel('Close file tab').click();
			await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0);

			// Closing a document that never loaded has nothing to save.
			expect(await workspace.readText('README.md')).toBe(document);
		} finally {
			await clearContentReadFault(electronApp);
		}
		expect(await workspace.readText('README.md')).toBe(document);
	});
}

// @covers documentation-sidebar-and-editor: Reading a document never rewrites it
test('closing an untouched Document does not rewrite it', async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-close-untouched',
		seed: { files: { 'README.md': document } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openDocumentationSidebar(mainWindow);
	await mainWindow.getByRole('treeitem', { name: /^Readme$/i }).click();
	await expect(
		mainWindow
			.locator('.documentation-editor__content')
			.getByText('Keep me', { exact: true }),
	).toBeVisible();
	const before = await stat(workspace.path('README.md'));

	await mainWindow.getByLabel('Close file tab').click();
	await expect(mainWindow.getByLabel('Close file tab')).toHaveCount(0);

	// A save replaces the file: a new inode and a new modification time.
	const after = await stat(workspace.path('README.md'));
	expect({ ino: after.ino, mtimeMs: after.mtimeMs }).toEqual({
		ino: before.ino,
		mtimeMs: before.mtimeMs,
	});
	expect(await workspace.readText('README.md')).toBe(document);
});

// @covers documentation-sidebar-and-editor: Document view saves only loaded content
test('a Document whose content read failed says so and loads on Retry', async ({
	createWorkspace,
	electronApp,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({
		name: 'documentation-content-read-failed',
		seed: { files: { 'README.md': document } },
	});
	await setProjectRoot(mainWindow, workspace.rootDir);
	await openDocumentationSidebar(mainWindow);
	const readme = mainWindow.getByRole('treeitem', { name: /^Readme$/i });
	await expect(readme).toBeVisible();

	await faultContentReads(electronApp, 'README.md', 'fail');
	try {
		await readme.click();
		const alert = mainWindow.locator('.file-panel [role="alert"]');
		await expect(alert).toContainText('Unable to load file');
		await expect(mainWindow.locator('.documentation-editor')).toHaveCount(0);
		await mainWindow.screenshot({ path: testInfo.outputPath('document-load-failed.png') });
	} finally {
		await clearContentReadFault(electronApp);
	}

	await mainWindow.locator('.file-panel').getByRole('button', { name: 'Retry' }).click();
	await expect(
		mainWindow
			.locator('.documentation-editor__content')
			.getByText('Keep me', { exact: true }),
	).toBeVisible();
	expect(await workspace.readText('README.md')).toBe(document);
});
