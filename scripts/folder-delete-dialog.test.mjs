import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import test from 'node:test';
import { build } from 'esbuild';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * The one dialog a folder or worktree delete asks: Cancel and Delete, the
 * removal warning for a worktree, and a switch that closes its terminals too.
 */

const require = createRequire(import.meta.url);
const testDirectory = await mkdtemp(join(process.cwd(), '.folder-delete-dialog-'));
const outputPath = join(testDirectory, 'folder-delete-dialog.cjs');
const designSystem = join(process.cwd(), 'packages/design-system/src/index.ts');
// The shared confirmation opens in the window's overlay layer, which static
// markup does not have. The design system's own tests cover that; here it is
// drawn in place, so the markup shows what the dialog asks.
const confirmInPlace = join(testDirectory, 'confirm-in-place.tsx');
await writeFile(
	confirmInPlace,
	`export * from ${JSON.stringify(designSystem)};
import { Button } from ${JSON.stringify(designSystem)};
export function Confirm({ open, title, body, verb, onAnswer, data, children }) {
	if (!open) return null;
	return (
		<div role="alertdialog" aria-label={title} {...data}>
			<h2>{title}</h2>
			{body ? <p>{body}</p> : null}
			{children}
			<Button kind="danger-filled" onClick={() => onAnswer(true)}>{verb}</Button>
			<Button onClick={() => onAnswer(false)}>Cancel</Button>
		</div>
	);
}
`,
);
await build({
	// The dialog and the root its choice needs, from one copy of the package.
	stdin: {
		contents:
			"export * from './src/components/folders/FolderDeleteDialog.tsx';\n" +
			`export { DesignRoot } from ${JSON.stringify(designSystem)};\n`,
		resolveDir: process.cwd(),
		loader: 'ts',
	},
	outfile: outputPath,
	bundle: true,
	format: 'cjs',
	platform: 'node',
	jsx: 'automatic',
	external: ['react', 'react-dom'],
	loader: { '.css': 'empty' },
	logLevel: 'silent',
	plugins: [
		{
			name: 'confirm-in-place',
			setup(plugin) {
				plugin.onResolve({ filter: /^@terminay\/design-system$/ }, () => ({
					path: confirmInPlace,
				}));
			},
		},
	],
});
const { DesignRoot, FolderDeleteDialog, RunningNote } = require(outputPath);

test.after(async () => {
	await rm(testDirectory, { recursive: true, force: true });
});

const idle = { count: 0, limited: false };
const render = (props) =>
	renderToStaticMarkup(
		React.createElement(
			DesignRoot,
			null,
			React.createElement(FolderDeleteDialog, { onAnswer: () => {}, ...props }),
		),
	);

// @covers project-folders: The delete question says each thing once
test('a worktree with panels names it, says what is lost once, and offers to close its terminals', () => {
	const html = render({
		folderName: 'feature',
		worktree: { path: '/repo-feature', warning: 'Deletes this folder from disk.' },
		panelCount: 2,
		running: idle,
	});
	assert.match(html, /<h2>Delete feature\?<\/h2>/);
	assert.doesNotMatch(html, /Delete worktree/);
	assert.match(html, /\/repo-feature/);
	assert.match(html, /Deletes this folder from disk\./);
	// The count is the switch's label, not a sentence of its own.
	assert.match(html, /Close all 2 terminals too/);
	assert.doesNotMatch(html, /still holds|What should happen|Move to General/);
	assert.match(html, />Cancel</);
	assert.match(html, />Delete</);
	// The switch is off when the dialog opens, with nothing under it.
	assert.match(html, /role="switch"[^>]*aria-checked="false"[^>]*data-folder-delete-panels="move"/);
	assert.doesNotMatch(html, /tds-row-detail/);
	assert.match(html, /data-folder-delete-dialog=""/);
});

test('a worktree with no panels offers no switch', () => {
	const html = render({
		folderName: 'feature',
		worktree: { path: '/repo-feature', warning: 'Gone.' },
		panelCount: 0,
		running: idle,
	});
	assert.match(html, /Delete feature\?/);
	assert.doesNotMatch(html, /role="switch"/);
	assert.match(html, />Delete</);
});

test('a plain folder carries no worktree warning and names its one panel', () => {
	const html = render({ folderName: 'Notes', panelCount: 1, running: idle });
	assert.match(html, /Delete Notes\?/);
	assert.doesNotMatch(html, /data-folder-delete-warning/);
	assert.doesNotMatch(html, /<p>/);
	assert.match(html, /Close its terminal too</);
});

test('the running line is not shown while the switch is off', () => {
	const html = render({
		folderName: 'feature',
		panelCount: 1,
		running: { count: 1, limited: false },
	});
	assert.doesNotMatch(html, /data-folder-delete-running/);
});

test('the running line counts busy terminals, or says it could not check', () => {
	const note = (running) =>
		renderToStaticMarkup(React.createElement(RunningNote, { running }));
	assert.match(note({ count: 1, limited: false }), /1 terminal has a process running/);
	assert.match(note({ count: 3, limited: true }), /3 terminals have a process running/);
	assert.match(note({ count: 0, limited: true }), /could not check/);
	assert.equal(note(idle), '');
});
