import assert from 'node:assert/strict';
import test from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Chromium component test; no Electron or privileged host APIs are involved.
// @covers recording: An empty timeline offers Settings
test('on a phone, View options holds only the server while empty, and does not reopen by itself', async () => {
	const bundle = await build({
		stdin: {
			contents: `
import { createRoot } from 'react-dom/client';
import { DesignRoot } from '@terminay/design-system';
import { SharedRecordingsLibraryPane } from './src/shared/SharedRecordingsLibraryPane';
const root = createRoot(document.getElementById('root'));
const noop = () => {};
const servers = { value: 'a', onChange: noop, options: [
  { value: 'a', label: 'Alpha server' }, { value: 'b', label: 'Beta server' } ] };
window.show = (count, twoServers) => {
  const recordings = Array.from({ length: count }, (_, index) => ({
    recordingId: 'r' + index, recordingState: 'completed', title: 'Recording ' + index,
    projectTitle: 'Alpha', projectColor: '#4db5ff', cwdLabel: '~', shellName: '/bin/zsh',
    startedAt: new Date().toISOString(), durationMs: 1000, bytesWritten: 10 }));
  root.render(<DesignRoot><SharedRecordingsLibraryPane layout="page" compact
    recordings={recordings} groupedRecordings={count === 0 ? [] : [['2026-01-01', recordings]]}
    isLoading={false} query="" onQueryChange={noop} onRefresh={noop} onDelete={noop}
    onOpenSettings={noop} onSelect={noop} selectedRecordingId={null}
    titleFor={(item) => item.title} durationFor={() => '1s'} updatedLabel="Updated now"
    server={twoServers ? servers : undefined}
    paging={{ total: count, allTotal: count, hasMore: false, loadingMore: false, onLoadMore: noop }}
  /></DesignRoot>);
};`,
			resolveDir: process.cwd(),
			loader: 'tsx',
		},
		bundle: true,
		write: false,
		jsx: 'automatic',
		loader: { '.css': 'empty', '.woff2': 'empty' },
		define: { 'process.env.NODE_ENV': '"production"' },
		logLevel: 'silent',
	});
	const browser = await chromium.launch({ headless: true });
	try {
		const page = await browser.newPage({ viewport: { width: 390, height: 780 } });
		page.setDefaultTimeout(10_000);
		await page.setContent('<div id="root"></div>');
		await page.addScriptTag({ content: bundle.outputFiles[0].text });
		const options = page.locator('[data-compact-view-options]');
		const sheet = page.locator('[data-compact-sheet]');
		const server = page.locator('[data-terminay-recordings-server-selector]');
		const refresh = page.locator('[data-terminay-recordings-refresh]');

		// Two servers, the chosen one empty: the sheet is only the choice.
		await page.evaluate(() => window.show(0, true));
		await options.click();
		await server.waitFor();
		assert.equal(await refresh.count(), 0);
		assert.equal(await sheet.getByText('Updated now').count(), 0);

		// Something recorded: the open sheet gains Refresh.
		await page.evaluate(() => window.show(1, true));
		await refresh.waitFor();
		assert.equal(await sheet.getByText('Updated now').count(), 1);

		// The last recording goes while the sheet is open on the only server:
		// there is nothing left to put in it, and it stays closed afterwards.
		await page.evaluate(() => window.show(1, false));
		await refresh.waitFor();
		await page.evaluate(() => window.show(0, false));
		await sheet.waitFor({ state: 'detached' });
		assert.equal(await options.count(), 0);
		await page.evaluate(() => window.show(1, false));
		await options.waitFor();
		assert.equal(await sheet.count(), 0);

		// The same for a search field opened and left empty.
		await page.getByRole('button', { name: 'Search', exact: true }).click();
		await page.locator('[data-compact-search]').waitFor();
		await page.evaluate(() => window.show(0, false));
		await page.getByText('No recordings yet').waitFor();
		await page.evaluate(() => window.show(1, false));
		await options.waitFor();
		assert.equal(await page.locator('[data-compact-search]').count(), 0);
	} finally {
		await browser.close();
	}
});
