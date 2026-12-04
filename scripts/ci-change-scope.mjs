#!/usr/bin/env node
// Decides whether a CI run's change touches code. A docs-only change skips
// every heavy job (ADR-0169); anything uncertain counts as code.
//
// Usage (in CI): node scripts/ci-change-scope.mjs
//   CI_EVENT_NAME   pull_request | push
//   CI_BASE_SHA     pull request base commit
//   CI_HEAD_SHA     pull request head commit, or the pushed commit
//   CI_BEFORE_SHA   the commit before a push
//   CI_TOKEN        read-only token to read the previous commit's status from
//                   the runner's GITHUB_SERVER_URL and GITHUB_REPOSITORY
// Appends `code=true|false` and `openspec-changes=<names>` to $GITHUB_OUTPUT.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ZERO_SHA = /^0+$/u;
const SHA = /^[0-9a-f]{7,64}$/u;
const DOCS_ROOTS = ['openspec/', 'docs/'];
const DOCS_EXTENSIONS = ['.md', '.yaml', '.png', '.svg'];

/** Whether a repository path is prose, spec YAML or an image that no build reads. */
export function isDocsOnlyPath(path) {
	if (typeof path !== 'string' || path === '') return false;
	if (path.startsWith('/') || path.includes('\\')) return false;
	const segments = path.split('/');
	if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return false;
	if (segments.length === 1) return path.endsWith('.md') && path.length > '.md'.length;
	return DOCS_ROOTS.some((root) => path.startsWith(root))
		&& DOCS_EXTENSIONS.some((extension) => path.endsWith(extension));
}

/** Classifies a list of changed paths: code unless every one is docs-only. */
export function classifyChangedPaths(paths) {
	if (paths.length === 0) return { code: true, reason: 'no changed paths were found' };
	const code = paths.filter((path) => !isDocsOnlyPath(path));
	if (code.length > 0) {
		const shown = code.slice(0, 5).join(', ');
		return { code: true, reason: `code paths changed: ${shown}${code.length > 5 ? `, and ${code.length - 5} more` : ''}` };
	}
	return { code: false, reason: `all ${paths.length} changed paths are docs-only` };
}

/** The active (not archived) OpenSpec changes a change touches, sorted. */
export function touchedActiveChanges(paths) {
	const names = new Set();
	for (const path of paths) {
		const match = /^openspec\/changes\/([a-z0-9][a-z0-9-]*)\//u.exec(path);
		if (match && match[1] !== 'archive') names.add(match[1]);
	}
	return [...names].sort();
}

const isSha = (value) => typeof value === 'string' && SHA.test(value) && !ZERO_SHA.test(value);

/**
 * Decides the scope of one CI event. `git` and `fetchStatus` are injected so
 * every branch can be tested; any failure yields code=true.
 */
export async function decideChangeScope({ event, baseSha, headSha, beforeSha, git, fetchStatus }) {
	const asCode = (reason, paths = []) => ({ code: true, reason, openspecChanges: touchedActiveChanges(paths) });
	let paths;
	try {
		if (event === 'pull_request') {
			if (!isSha(baseSha) || !isSha(headSha)) return asCode('the pull request base or head commit is unknown');
			paths = git.diffNames(`${baseSha}...${headSha}`);
		} else if (event === 'push') {
			if (!isSha(headSha)) return asCode('the pushed commit is unknown');
			if (!isSha(beforeSha)) return asCode('the push has no previous commit (a new branch)');
			if (!git.isAncestor(beforeSha, headSha)) return asCode('the previous commit is not an ancestor of the push (a force push)');
			paths = git.diffNames(`${beforeSha}..${headSha}`);
		} else {
			return asCode(`the event ${JSON.stringify(event)} is not classified`);
		}
	} catch (error) {
		return asCode(`the changed paths could not be computed: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`);
	}

	const classified = classifyChangedPaths(paths);
	const openspecChanges = touchedActiveChanges(paths);
	if (classified.code || event !== 'push') return { ...classified, openspecChanges };

	// A docs-only push may have cancelled an earlier code push's run on main.
	// Skip only when the commit before it is known to be green.
	let state;
	try {
		state = await fetchStatus(beforeSha);
	} catch (error) {
		return asCode(`the previous commit's CI status could not be read: ${error instanceof Error ? error.message : String(error)}`, paths);
	}
	if (state !== 'success') return asCode(`the previous commit's CI status is ${JSON.stringify(state)}, not success`, paths);
	return { ...classified, reason: `${classified.reason}, and the previous commit is green`, openspecChanges };
}

/** Git operations on the working repository. */
export function repositoryGit(cwd = process.cwd()) {
	const run = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	return {
		diffNames: (range) => run(['diff', '--name-only', '--no-renames', '-z', range]).split('\0').filter(Boolean),
		isAncestor: (ancestor, descendant) => {
			try {
				run(['merge-base', '--is-ancestor', ancestor, descendant]);
				return true;
			} catch {
				return false;
			}
		},
	};
}

/** Reads a commit's combined status from the Gitea API with the job's read-only token. */
export function giteaStatusReader({ serverUrl, repository, token, fetchImpl = fetch }) {
	return async (sha) => {
		if (!serverUrl || !repository) throw new Error('the server URL or repository is unknown');
		const response = await fetchImpl(`${serverUrl.replace(/\/+$/u, '')}/api/v1/repos/${repository}/commits/${sha}/status`, {
			headers: { accept: 'application/json', ...(token ? { authorization: `token ${token}` } : {}) },
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) throw new Error(`HTTP ${response.status}`);
		const body = await response.json();
		return typeof body?.state === 'string' ? body.state : 'unknown';
	};
}

async function main() {
	const env = process.env;
	const decision = await decideChangeScope({
		event: env.CI_EVENT_NAME,
		baseSha: env.CI_BASE_SHA,
		headSha: env.CI_HEAD_SHA,
		beforeSha: env.CI_BEFORE_SHA,
		git: repositoryGit(),
		fetchStatus: giteaStatusReader({
			serverUrl: env.CI_SERVER_URL ?? env.GITHUB_SERVER_URL,
			repository: env.CI_REPOSITORY ?? env.GITHUB_REPOSITORY,
			token: env.CI_TOKEN,
		}),
	});
	// A change can delete or archive a change directory: validate only those left.
	const openspecChanges = decision.openspecChanges.filter((name) => existsSync(`openspec/changes/${name}`));
	console.log(`code=${decision.code}: ${decision.reason}`);
	console.log(`touched OpenSpec changes: ${openspecChanges.join(' ') || '(none)'}`);
	if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `code=${decision.code}\nopenspec-changes=${openspecChanges.join(' ')}\n`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
	main().catch((error) => {
		// Never let a classifier bug skip verification: report code.
		console.error(error);
		console.log('code=true: the classifier failed');
		if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, 'code=true\nopenspec-changes=\n');
	});
}
