/**
 * A running Terminay for the UI review to look at (ui-adherence-check).
 *
 * Launches the built app the way the E2E suite does, with the fake bot
 * service, a sample project and Chromium's debugging port on loopback. The
 * reviewer, in another container that shares this one's network, drives it
 * through that port. The session ends when the done file appears.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { launchDesktopApp } from '../../../e2e/fixtures';
import { prepareWindow } from '../../../e2e/support/app';
import { setProjectRoot } from '../../../e2e/support/ui';
import { createFixtureWorkspace } from '../../../e2e/support/workspace';

const PORT = 9222;
const STATE = process.env.UI_REVIEW_STATE ?? '/tmp/ui-review';
const LIMIT_MS = Number(process.env.UI_REVIEW_SESSION_MS ?? 25 * 60_000);

// biome-ignore lint/correctness/noEmptyPattern: Playwright fixture callbacks require an object pattern here.
test('a live app for the UI review', async ({}, testInfo) => {
	mkdirSync(STATE, { recursive: true });
	const tempDir = await mkdtemp(path.join(os.tmpdir(), 'terminay-ui-review-'));
	const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'terminay-ui-review-data-'));
	const project = await createFixtureWorkspace(path.join(tempDir, 'projects'), { name: 'sample' });
	const { electronApp, close } = await launchDesktopApp({
		args: [`--remote-debugging-port=${PORT}`],
		bots: true,
		tempDir,
		userDataDir,
		testInfo,
	});
	try {
		const page = await prepareWindow(await electronApp.firstWindow());
		await electronApp.evaluate(({ BrowserWindow }) => {
			for (const window of BrowserWindow.getAllWindows()) window.setBounds({ x: 0, y: 0, width: 1440, height: 900 });
		});
		await expect(page.locator('.project-tabbar')).toBeVisible({ timeout: 60_000 });
		await setProjectRoot(page, project.rootDir);
		writeFileSync(path.join(STATE, 'ready'), `${JSON.stringify({ port: PORT, project: project.rootDir })}\n`);
		const end = Date.now() + LIMIT_MS;
		while (!existsSync(path.join(STATE, 'done')) && Date.now() < end) await new Promise((done) => setTimeout(done, 1000));
	} catch (error) {
		writeFileSync(path.join(STATE, 'failed'), `${error instanceof Error ? error.message : String(error)}\n`);
		throw error;
	} finally {
		await close();
	}
});
