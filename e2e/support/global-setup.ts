import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { prebundleSharedWebShellDependencies } from './shared-web-shell-fixture';

const viteCache = path.resolve(import.meta.dirname, '../../node_modules/.vite');

/** The committed optimizer's identity, to tell a reused cache from a rebuilt one. */
async function optimizerState(): Promise<string> {
	const entries = await readdir(viteCache).catch(() => [] as string[]);
	const metadata = await readFile(path.join(viteCache, 'deps/_metadata.json'), 'utf8')
		.then((text) => {
			const { hash, configHash, lockfileHash, browserHash } = JSON.parse(text);
			return JSON.stringify({ hash, configHash, lockfileHash, browserHash });
		})
		.catch((error: unknown) => `unreadable (${String(error)})`);
	return `${metadata} dirs=${entries.join(',')}`;
}

/** Runs once per Playwright invocation, before any shard's first test. */
export default async function globalSetup(): Promise<void> {
	const started = Date.now();
	const before = await optimizerState();
	process.stdout.write(`E2E global setup: starting with optimizer ${before}\n`);
	await prebundleSharedWebShellDependencies();
	const after = await optimizerState();
	process.stdout.write(
		`E2E global setup: browser-shell optimizer ready in ${Date.now() - started}ms; ${before === after ? 'reused' : 'REBUILT'}\n  before ${before}\n  after  ${after}\n`,
	);
}
