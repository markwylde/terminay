import { chmod, readdir, writeFile } from 'node:fs/promises';
import { expect, test } from './support/browser-workspace';
import { keepReviewImages, reviewImage } from './support/review-images';
import {
	openDocumentationSidebar,
	selectSidebarGroup,
	setProjectRoot,
} from './support/ui';

function seededDocuments(count: number): Record<string, string> {
	const files: Record<string, string> = { 'README.md': '# Read me' };
	for (let index = 0; index < count; index += 1) {
		const folder = `docs/section-${index % 12}`;
		files[`${folder}/note-${index}.md`] = `# Note ${index}\n\nBody.\n`;
	}
	return files;
}

function seededDirectories(count: number): string[] {
	return Array.from({ length: count }, (_, index) => `docs/section-${index}`);
}

// @covers documentation-sidebar-and-editor: Background catalog indexing owned by the project
test('Documentation expands itself on the first visit and indexes in the background', async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-background-index',
		seed: {
			directories: seededDirectories(12),
			files: seededDocuments(240),
		},
	});
	await setProjectRoot(mainWindow, workspace.rootDir);

	await selectSidebarGroup(mainWindow, 'documentation');
	const pane = mainWindow
		.locator('.project-workspace--active .sidebar-pane')
		.filter({
			has: mainWindow.locator('.sidebar-pane__title', {
				hasText: 'Documentation',
			}),
		});
	// No header click: selecting the group is what expands the pane.
	await expect(pane).not.toHaveClass(/sidebar-pane--collapsed/);
	await expect(pane.getByRole('tree')).toBeVisible({ timeout: 15_000 });
	await expect(
		pane.getByRole('button', { name: 'Reload documentation' }),
	).toBeVisible({ timeout: 15_000 });
	await expect(pane.locator('.sidebar-pane__count')).toHaveText('241');

	// Switching group, hiding the sidebar, and collapsing the pane must all leave
	// the catalog intact rather than restarting the index.
	await selectSidebarGroup(mainWindow, 'explorer');
	await selectSidebarGroup(mainWindow, 'documentation');
	await expect(pane).not.toHaveClass(/sidebar-pane--collapsed/);
	await expect(pane.locator('.sidebar-pane__count')).toHaveText('241');

	await pane.locator('.sidebar-pane__header').click();
	await expect(pane).toHaveClass(/sidebar-pane--collapsed/);
	await expect(pane.locator('.sidebar-pane__count')).toHaveText('241');
	await pane.locator('.sidebar-pane__header').click();
	await expect(pane).not.toHaveClass(/sidebar-pane--collapsed/);
	await expect(pane.getByRole('tree')).toBeVisible();
	await expect(pane.getByText('Loading documentation…')).toHaveCount(0);

	// A manual collapse survives a later visit in the same app session.
	await pane.locator('.sidebar-pane__header').click();
	await expect(pane).toHaveClass(/sidebar-pane--collapsed/);
	await selectSidebarGroup(mainWindow, 'explorer');
	await selectSidebarGroup(mainWindow, 'documentation');
	await expect(pane).toHaveClass(/sidebar-pane--collapsed/);
});

// @covers documentation-sidebar-and-editor: Indexing progress and cancellation in the pane header
test('A documentation index can be stopped from the pane header', async ({
	createWorkspace,
	mainWindow,
}) => {
	const workspace = await createWorkspace({
		name: 'documentation-index-stop',
		seed: {
			directories: seededDirectories(12),
			files: seededDocuments(240),
		},
	});
	await setProjectRoot(mainWindow, workspace.rootDir);

	await selectSidebarGroup(mainWindow, 'documentation');
	const pane = mainWindow
		.locator('.project-workspace--active .sidebar-pane')
		.filter({
			has: mainWindow.locator('.sidebar-pane__title', {
				hasText: 'Documentation',
			}),
		});
	const refresh = pane.getByRole('button', { name: 'Reload documentation' });
	const stop = pane.getByRole('button', {
		name: 'Stop indexing documentation',
	});
	await expect(refresh).toBeVisible({ timeout: 15_000 });
	await expect(pane.locator('.sidebar-pane__count')).toHaveText('241');

	// A rebuild of this fixture can settle between two Playwright polls, so the
	// page itself presses stop on the very commit that renders it.
	await mainWindow.evaluate(() => {
		const state = { stopped: false, sawSpinner: false };
		(window as unknown as { __docsStop: typeof state }).__docsStop = state;
		const observer = new MutationObserver(() => {
			const button = document.querySelector<HTMLButtonElement>(
				'.project-workspace--active button[aria-label="Stop indexing documentation"]',
			);
			if (button === null) return;
			state.sawSpinner =
				document.querySelector(
					'.project-workspace--active .sidebar-pane__action-spinner',
				) !== null;
			state.stopped = true;
			observer.disconnect();
			button.click();
		});
		observer.observe(document.body, { childList: true, subtree: true });
	});
	await refresh.click();
	await expect
		.poll(() =>
			mainWindow.evaluate(
				() =>
					(
						window as unknown as {
							__docsStop: { stopped: boolean; sawSpinner: boolean };
						}
					).__docsStop,
			),
		)
		.toEqual({ stopped: true, sawSpinner: true });
	await expect(refresh).toBeVisible();
	await expect(stop).toHaveCount(0);
	// Stopping keeps the catalog that was already loaded.
	await expect(pane.locator('.sidebar-pane__count')).toHaveText('241');
	await expect(pane.getByRole('tree')).toBeVisible();
});

// @covers documentation-sidebar-and-editor: Bounded discovery
test('Documentation lists readable documents when a project folder is unreadable', async ({
	createWorkspace,
	mainWindow,
}, testInfo) => {
	const workspace = await createWorkspace({
		name: 'documentation-unreadable-folder',
		seed: {
			files: {
				'README.md': '# Readme',
				'volume/private.md': '# Private',
			},
		},
	});
	const unreadable = workspace.path('volume');
	await chmod(unreadable, 0o000);
	try {
		await expect(readdir(unreadable)).rejects.toMatchObject({ code: 'EACCES' });
		await setProjectRoot(mainWindow, workspace.rootDir);
		const pane = await openDocumentationSidebar(mainWindow);
		await expect(pane.getByRole('treeitem', { name: 'Readme' })).toBeVisible();
		await expect(pane.getByRole('treeitem')).toHaveCount(1);
		await expect(pane.getByRole('status')).toHaveText(
			'Showing a partial document catalog.',
		);
		if (process.env.TERMINAY_E2E_REVIEW_IMAGES === '1')
			await pane.screenshot({
				path: testInfo.outputPath('partial-documentation.png'),
			});
	} finally {
		await chmod(unreadable, 0o700);
	}
});

test.describe('large Documentation catalog', () => {
	test.beforeEach(async ({ page }, info) => {
		if (!keepReviewImages(info)) return;
		await page.addInitScript(() => {
			localStorage.setItem('terminay.connection-host-settings.v1', JSON.stringify({ appearance: 'system' }));
		});
	});

	// @covers documentation-sidebar-and-editor: Document catalog query
	test('documents on both sides of the entry limit appear once', async ({
		createWorkspace,
		mainWindow,
	}, info) => {
		test.setTimeout(90_000);
		const workspace = await createWorkspace({
			name: 'documentation-paged-catalog',
			seed: {
				directories: ['entries'],
				files: {
					'a-readme.md': '---\ntitle: Getting Started\n---\n# Getting Started',
					'z-guide.md': '---\ntitle: Project Guide\n---\n# Project Guide',
				},
			},
		});
		// The catalog admits 25,000 entries per request, including non-Markdown entries.
		const files = 25_001;
		const batchSize = 256;
		for (let start = 0; start < files; start += batchSize) {
			await Promise.all(Array.from({ length: Math.min(batchSize, files - start) }, (_, offset) =>
				writeFile(workspace.path('entries', `file-${start + offset}.txt`), ''),
			));
		}
		await setProjectRoot(mainWindow, workspace.rootDir);
		const pane = await openDocumentationSidebar(mainWindow);
		const tree = pane.getByRole('tree');
		await expect(tree.getByRole('treeitem', { name: /^Project Guide/ })).toHaveCount(1, { timeout: 30_000 });
		await expect(tree.getByRole('treeitem', { name: /^Getting Started/ })).toHaveCount(1);
		await expect(tree.getByRole('treeitem')).toHaveCount(2);
		await expect(pane.getByText('Showing a partial document catalog.')).toHaveCount(0);

		if (keepReviewImages(info)) {
			for (const colorScheme of ['light', 'dark'] as const) {
				await mainWindow.emulateMedia({ colorScheme });
				await mainWindow.waitForFunction(
					(scheme) => document.documentElement.dataset.tdsTheme === scheme,
					colorScheme,
				);
				await reviewImage(mainWindow, info, `documentation-pagination-${colorScheme}`);
			}
		}
	});
});
