import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Chromium component test; no Electron or privileged host APIs are involved.
// @covers workspace-dashboard: Deleting a workflow from the Workflows section
test('a delete the server refuses is said where the workflow is still shown, and nowhere else', async () => {
	const bundle = await build({
		stdin: {
			contents: `
import { createRoot } from 'react-dom/client';
import { ConfirmProvider, DesignRoot } from '@terminay/design-system';
import { WorkflowDeleteFailure, WorkflowDeleteProvider, WorkflowMore } from './src/workspace/workflows/WorkflowDelete';
const row = (id, title) => ({ key: id, workflowTitle: title, workflowName: 'OpenSpec', title, ownerTitle: title, view: { id, state: 'attached', unfinished: true, endedAt: null, workflow: { title, name: 'OpenSpec' } } });
const rows = [row('a', 'Alpha'), row('b', 'Beta')];
window.asked = [];
const onDelete = (each) => { window.asked.push(each.key); return new Promise((_, reject) => { window.refuse = () => reject(new Error('no')); }); };
const root = createRoot(document.getElementById('root'));
// As the narrow section draws it: the list, or one workflow's page.
window.show = (keys, page) => {
  const shown = rows.filter((each) => keys.includes(each.key));
  root.render(<DesignRoot><ConfirmProvider><WorkflowDeleteProvider onDelete={onDelete}>
    <WorkflowDeleteFailure rows={shown} />
    {page ? shown.map((each) => <WorkflowMore key={each.key} row={each} />) : <p>The list</p>}
  </WorkflowDeleteProvider></ConfirmProvider></DesignRoot>);
};`,
			resolveDir: process.cwd(),
			loader: 'tsx',
		},
		bundle: true,
		write: false,
		jsx: 'automatic',
		loader: { '.css': 'empty', '.woff2': 'empty' },
		alias: {
			'@terminay/client-core': './packages/client-core/src/index.ts',
			'@terminay/protocol': './packages/protocol/src/index.ts',
			'@terminay/design-system': './packages/design-system/src/index.ts',
		},
		define: { 'process.env.NODE_ENV': '"production"' },
		logLevel: 'silent',
	});
	const browser = await chromium.launch({ headless: true });
	try {
		const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
		page.setDefaultTimeout(10_000);
		await page.setContent('<div id="root"></div>');
		await page.addScriptTag({ content: bundle.outputFiles[0].text });
		const failure = page.getByRole('alert').filter({ hasText: 'could not be deleted' });
		const ask = async (answer) => {
			await page.locator('[data-workflows-home-more="a"]').click();
			await page.locator('[data-workflows-home-delete="a"]').click();
			await page.getByRole('alertdialog').getByRole('button', { name: answer, exact: true }).click();
			await page.getByRole('alertdialog').waitFor({ state: 'detached' });
		};

		// Cancelling asks the server nothing.
		await page.evaluate(() => window.show(['a'], true));
		await ask('Cancel');
		assert.deepEqual(await page.evaluate(() => window.asked), []);

		// Back on the list before the server answers: the list says it failed.
		await ask('Delete');
		await page.evaluate(() => window.show(['a', 'b'], false));
		assert.equal(await failure.count(), 0);
		await page.evaluate(() => window.refuse());
		await failure.waitFor();
		assert.match(await failure.innerText(), /“Alpha” could not be deleted\./);
		assert.deepEqual(await page.evaluate(() => window.asked), ['a']);

		// Not on another workflow's page, nor once the workflow has gone.
		await page.evaluate(() => window.show(['b'], true));
		await failure.waitFor({ state: 'detached' });
		await page.evaluate(() => window.show(['b'], false));
		assert.equal(await failure.count(), 0);
	} finally {
		await browser.close();
	}
});
