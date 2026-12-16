#!/usr/bin/env node

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { botCiImageCache, restoreBotCiImageCache, publishBotCiImageCache } from './bot-ci-image-cache.mjs';
import { BOT_BROWSER_SECCOMP } from '../packages/server-core/dist/botService/browserSandbox.js';
import { planBotImage } from '../packages/server-core/dist/botService/image.js';

// Exercise the same Dockerfile generator, scripts, IDs and pinned contribution
// used by the application. Do not overlay scripts onto an arbitrary old image.
const root = path.resolve(import.meta.dirname, '..');
const context = await mkdtemp(path.join(tmpdir(), 'terminay-bot-mcp-ci-'));
const suffix = randomBytes(6).toString('hex');
const image = `terminay-bot-mcp-test:${suffix}`;
const harness = `terminay-bot-mcp-harness:${suffix}`;
const pin = `terminay-bot-mcp-pin-${suffix}`;
const runDocker = (args, { capture = false, timeout } = {}) =>
	execFileSync('docker', args, { stdio: capture ? 'pipe' : 'inherit', encoding: capture ? 'utf8' : undefined, cwd: root, timeout: timeout ?? (['build'].includes(args[0]) ? 1200000 : ['pull', 'push', 'run'].includes(args[0]) ? 240000 : 30000) });
const docker = (...args) => runDocker(args);
const mirrorHoldsBases = (dockerfile, mirror) => {
	for (const [, base] of dockerfile.matchAll(/^FROM (\S+)/gmu)) {
		if (!base.startsWith(`${mirror}/`)) continue;
		try {
			runDocker(['manifest', 'inspect', base], { capture: true });
		} catch {
			console.warn(`${base} is not available; building from Docker Hub`);
			return false;
		}
	}
	return true;
};
let cache;
try {
	execFileSync(
		process.execPath,
		['--test', '--test-force-exit', '--test-timeout=120000', 'scripts/bot-runtime-public-inputs.test.mjs'],
		{ stdio: 'inherit', cwd: root, timeout: 120000 },
	);
	execFileSync(
		'python3',
		[
			'-B',
			'-m',
			'unittest',
			'discover',
			'-s',
			'docker/terminay-bot',
			'-p',
			'test_desktop_*.py',
		],
		{ stdio: 'inherit', cwd: root, timeout: 120000 },
	);
	execFileSync(
		'python3',
		[
			'-B',
			'-m',
			'unittest',
			'discover',
			'-s',
			'extensions/builtin-agents/test/bots',
			'-p',
			'test_desktop_*.py',
		],
		{ stdio: 'inherit', cwd: root, timeout: 120000 },
	);
	docker('info');
	const pkg = JSON.parse(
		await readFile(
			path.join(root, 'extensions/builtin-agents/package.json'),
			'utf8',
		),
	);
	const agents = pkg.terminay.contributes.botAgents;
	const agent = agents.find((a) => a.nativeDriver === 'claude-code-cli');
	if (!agent) throw new Error('pinned Claude bot contribution is required');
	const source = path.join(
		root,
		'packages/server-core/dist/botService/image-context',
	);
	const plan = await planBotImage(
		source,
		agents.map((a) => ({
			id: a.id,
			install: { npm: a.imageInstall.npm, apt: a.imageInstall.debian ?? [] },
		})),
		1000,
		1000,
	);
	const sourcePlan = await planBotImage(
		path.join(root, 'docker/terminay-bot'),
		agents.map((a) => ({
			id: a.id,
			install: { npm: a.imageInstall.npm, apt: a.imageInstall.debian ?? [] },
		})),
		1000,
		1000,
	);
	if (sourcePlan.fingerprint !== plan.fingerprint)
		throw new Error('the shipped bot image context is stale');
	const botContext = path.join(context, 'bot');
	await cp(source, botContext, { recursive: true });
	// The shipped Dockerfile pulls from Docker Hub. The internal Gitea CI takes
	// its base from the mirror instead (scripts/docker-hub-build-args.sh), unless
	// the mirror no longer holds that tag.
	const mirror = process.env.TERMINAY_DOCKER_HUB_MIRROR;
	const mirrored = mirror
		? plan.dockerfile.replace(/^FROM docker\.io\/library\//gmu, `FROM ${mirror}/`)
		: plan.dockerfile;
	const dockerfile = mirror && mirrorHoldsBases(mirrored, mirror) ? mirrored : plan.dockerfile;
	await writeFile(path.join(botContext, 'Dockerfile'), dockerfile);
	const cacheRepository = process.env.TERMINAY_BOT_MCP_IMAGE_CACHE;
	if (cacheRepository) {
		const platform = runDocker(['info', '--format', '{{.OSType}}/{{.Architecture}}'], { capture: true }).trim();
		cache = botCiImageCache({ repository: cacheRepository, platform, fingerprint: plan.fingerprint, dockerfile });
	}
	const restored = restoreBotCiImageCache(cache, runDocker);
	docker(
		'build',
		'--build-arg',
		'BUILDKIT_INLINE_CACHE=1',
		...(cache ? ['--platform', cache.platform] : []),
		...(restored ? ['--cache-from', cache.reference] : []),
		'--build-arg',
		'BOT_UID=1000',
		'--build-arg',
		'BOT_GID=1000',
		'-t',
		image,
		botContext,
	);
	// The CI daemon is shared with other jobs and a scheduled fleet prune. The
	// suite starts and removes one container per test, so between tests nothing
	// used the image and run 33162 lost it mid-suite (docker run exit 125, then
	// "No such image" at cleanup). A running container keeps it until we finish.
	docker('run', '-d', '--rm', '--network', 'none', '--name', pin, '--entrypoint', '/bin/sleep', image, 'infinity');
	const runnerContext = path.join(context, 'runner');
	await build({
		entryPoints: [
			path.join(root, 'packages/server-core/test/bot-runtime-real.test.mjs'),
		],
		bundle: true,
		platform: 'node',
		format: 'esm',
		outfile: path.join(runnerContext, 'test.mjs'),
	});
	await cp(
		path.join(root, 'extensions/builtin-agents/test/bots'),
		path.join(runnerContext, 'bots'),
		{ recursive: true },
	);
	await cp(
		path.join(root, 'extensions/builtin-agents/package.json'),
		path.join(runnerContext, 'bots/package.json'),
	);
	await writeFile(
		path.join(runnerContext, 'Dockerfile'),
		`FROM ${image}\nCOPY test.mjs /test.mjs\nCOPY bots /tmp/bots\nENTRYPOINT ["node", "--test", "--test-force-exit", "--test-timeout=120000", "/test.mjs"]\n`,
	);
	docker('build', '-t', harness, runnerContext);
	const seccompPath = path.join(context, 'browser-seccomp.json');
	await writeFile(seccompPath, JSON.stringify(BOT_BROWSER_SECCOMP));
	for (const agent of ['codex', 'claude-code'])
		docker(
			'run',
			'--rm',
			'--network',
			'none',
			'--user',
			'bot',
			'--env',
			'HOME=/home/bot',
			'--entrypoint',
			'node',
			harness,
			'/tmp/bots/run.mjs',
			agent,
		);
	docker(
		'run',
		'--rm',
		'--network',
		'none',
		'--user',
		'bot',
		'--env',
		'HOME=/home/bot',
		'--security-opt',
		`seccomp=${seccompPath}`,
		'--entrypoint',
		'bash',
		harness,
		'/tmp/bots/desktop-gate.sh',
	);
	// The source is daemon-side, which also works when the CI job reaches its
	// Docker daemon over TCP. The code under test only receives a local socket.
	const socket =
		process.env.TERMINAY_BOT_MCP_DAEMON_SOCKET ?? '/var/run/docker.sock';
	if (!path.isAbsolute(socket))
		throw new Error('an absolute daemon-side socket is required');
	// The whole real-container suite runs in this one container, about ten
	// tests in series, each bounded at two minutes by node --test. Together
	// they took over 200 s of the 240 s other runs get on a loaded host (run
	// 32164), so this run's bound covers the suite, not one test.
	runDocker([
		'run',
		'--rm',
		'--security-opt',
		'label=disable',
		'--network',
		'none',
		'--mount',
		`type=bind,source=${socket},target=/var/run/docker.sock`,
		'--env',
		'DOCKER_HOST=unix:///var/run/docker.sock',
		'--env',
		'TERMINAY_BOT_MCP_REQUIRED=1',
		'--env',
		`TERMINAY_BOT_MCP_SMOKE_IMAGE=${image}`,
		harness,
	], { timeout: 600_000 });
	if (cache) {
		publishBotCiImageCache(cache, image, runDocker);
	}
} finally {
	try {
		runDocker(['rm', '--force', pin], { capture: true });
	} catch {
		/* Never started. */
	}
	try {
		docker('image', 'rm', '--no-prune', harness, image);
	} catch {
		/* Keep the test's failure. */
	}
	if (cache) {
		try {
			runDocker(['image', 'inspect', cache.reference], { capture: true });
			docker('image', 'rm', '--no-prune', cache.reference);
		} catch { /* a miss or a tag still used by another job */ }
	}
	await rm(context, { recursive: true, force: true });
}
