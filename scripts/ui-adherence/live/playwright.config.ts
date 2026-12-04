import { defineConfig } from '@playwright/test';

// Runs the one live session the UI review drives; never part of the E2E suite.
export default defineConfig({
	testDir: '.',
	testMatch: 'session.spec.ts',
	timeout: 0,
	retries: 0,
	workers: 1,
	reporter: 'list',
});
