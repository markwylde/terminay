#!/usr/bin/env node
// Decides whether a CI run's change touches code. A docs-only change skips
// every heavy job (ADR-0171); anything uncertain counts as code.
//
// Usage (in CI): node scripts/ci-change-scope.mjs
//   CI_EVENT_NAME   pull_request | push
//   CI_BASE_SHA     pull request base commit
//   CI_HEAD_SHA     pull request head commit, or the pushed commit
//   CI_BEFORE_SHA   the commit before a push
//   CI_TOKEN        read-only token to read earlier commits' statuses from
//                   the runner's GITHUB_SERVER_URL and GITHUB_REPOSITORY
// Appends `code=true|false` and `openspec-changes=<names>` to $GITHUB_OUTPUT.

import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ZERO_SHA = /^0+$/u;
const SHA = /^[0-9a-f]{7,64}$/u;
const DOCS_ROOTS = ['openspec/', 'docs/'];
const DOCS_EXTENSIONS = ['.md', '.yaml', '.png', '.svg'];
// Runbooks and security documents whose contents tests assert on: a change to
// them is code.
const CODE_UNDER_DOCS = ['docs/operations/', 'docs/security/'];
/** How far back a push looks for the last commit CI reported on. */
export const VERIFIED_COMMIT_SEARCH_DEPTH = 20;

/** Whether a repository path is prose, spec YAML or an image that no build or test reads. */
export function isDocsOnlyPath(path) {
	if (typeof path !== 'string' || path === '') return false;
	if (path.startsWith('/') || path.includes('\\')) return false;
	const segments = path.split('/');
	if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) return false;
	if (segments.length === 1) return path.endsWith('.md') && path.length > '.md'.length;
	if (CODE_UNDER_DOCS.some((prefix) => path.startsWith(prefix))) return false;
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

/**
 * The OpenSpec changes a diff adds: active (not archived) change directories
 * whose every changed file is new. Editing an existing change does not count.
 * Every active change, stale deltas included, is validated by the separate
 * openspec-all job (ADR-0214).
 */
export function addedActiveChanges(entries) {
	const statuses = new Map();
	for (const { status, path } of entries) {
		const match = /^openspec\/changes\/([a-z0-9][a-z0-9-]*)\//u.exec(path);
		if (!match || match[1] === 'archive') continue;
		statuses.set(match[1], [...(statuses.get(match[1]) ?? []), status]);
	}
	return [...statuses].filter(([, list]) => list.every((status) => status === 'A')).map(([name]) => name).sort();
}

const isSha = (value) => typeof value === 'string' && SHA.test(value) && !ZERO_SHA.test(value);
const describe = (error) => (error instanceof Error ? error.message.split('\n')[0] : String(error));

/**
 * Decides the scope of one CI event. `git` and `fetchStatus` are injected so
 * every branch can be tested; any failure yields code=true.
 */
export async function decideChangeScope({ event, baseSha, headSha, beforeSha, git, fetchStatus }) {
	const asCode = (reason, entries = []) => ({ code: true, reason, openspecChanges: addedActiveChanges(entries) });
	const decide = (entries, reason) => {
		const classified = classifyChangedPaths(entries.map((entry) => entry.path));
		return { ...classified, reason: reason ? `${classified.reason}, ${reason}` : classified.reason, openspecChanges: addedActiveChanges(entries) };
	};
	try {
		if (event === 'pull_request') {
			if (!isSha(baseSha) || !isSha(headSha)) return asCode('the pull request base or head commit is unknown');
			return decide(git.diff(`${baseSha}...${headSha}`));
		}
		if (event !== 'push') return asCode(`the event ${JSON.stringify(event)} is not classified`);
		if (!isSha(headSha)) return asCode('the pushed commit is unknown');
		if (!isSha(beforeSha)) return asCode('the push has no previous commit (a new branch)');
		if (!git.isAncestor(beforeSha, headSha)) return asCode('the previous commit is not an ancestor of the push (a force push)');
		const pushed = git.diff(`${beforeSha}..${headSha}`);
		if (classifyChangedPaths(pushed.map((entry) => entry.path)).code) return decide(pushed);

		// A docs-only push may have cancelled an earlier code push's run, and
		// commits CI never ran for (the spec-progress widget) carry no status.
		// Skip only when the newest commit CI reported on is green and
		// everything since it is docs-only.
		for (const sha of git.firstParents(beforeSha, VERIFIED_COMMIT_SEARCH_DEPTH)) {
			let status;
			try {
				status = await fetchStatus(sha);
			} catch (error) {
				return asCode(`the CI status of ${sha} could not be read: ${describe(error)}`, pushed);
			}
			if (status.total === 0) continue;
			if (status.state !== 'success') return asCode(`the last verified commit ${sha} is ${JSON.stringify(status.state)}, not success`, pushed);
			const since = git.diff(`${sha}..${headSha}`);
			const decision = decide(since, `since the green commit ${sha}`);
			return decision.code ? decision : { ...decision, openspecChanges: addedActiveChanges(since) };
		}
		return asCode(`no commit in the last ${VERIFIED_COMMIT_SEARCH_DEPTH} has CI statuses`, pushed);
	} catch (error) {
		return asCode(`the changed paths could not be computed: ${describe(error)}`);
	}
}

/** Git operations on the working repository. */
export function repositoryGit(cwd = process.cwd()) {
	const run = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
	return {
		/** Changed files as `{ status, path }`; renames are a deletion and an addition. */
		diff: (range) => {
			const fields = run(['diff', '--name-status', '--no-renames', '-z', range]).split('\0');
			const entries = [];
			for (let index = 0; index + 1 < fields.length; index += 2) entries.push({ status: fields[index][0], path: fields[index + 1] });
			return entries;
		},
		isAncestor: (ancestor, descendant) => {
			try {
				run(['merge-base', '--is-ancestor', ancestor, descendant]);
				return true;
			} catch {
				return false;
			}
		},
		firstParents: (sha, count) => run(['rev-list', '--first-parent', `--max-count=${count}`, sha]).split('\n').filter(Boolean),
	};
}

const STATUS_PAGE_SIZE = 50;
const STATUS_PAGE_LIMIT = 10;

/**
 * Reads a commit's combined status from the Gitea API with the job's read-only
 * token. Gitea computes the combined `state` from one page of statuses only
 * (30 by default), so a failing check past the first page would read as
 * success: this reads every page and combines the latest status per context.
 */
export function giteaStatusReader({ serverUrl, repository, token, fetchImpl = fetch }) {
	return async (sha) => {
		if (!serverUrl || !repository) throw new Error('the server URL or repository is unknown');
		const base = `${serverUrl.replace(/\/+$/u, '')}/api/v1/repos/${repository}/commits/${sha}/status`;
		const statuses = [];
		for (let page = 1; ; page += 1) {
			if (page > STATUS_PAGE_LIMIT) throw new Error(`more than ${STATUS_PAGE_LIMIT * STATUS_PAGE_SIZE} statuses`);
			const response = await fetchImpl(`${base}?limit=${STATUS_PAGE_SIZE}&page=${page}`, {
				headers: { accept: 'application/json', ...(token ? { authorization: `token ${token}` } : {}) },
				signal: AbortSignal.timeout(15_000),
			});
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			const body = await response.json();
			// Gitea sends `statuses: null` for a commit CI never reported on.
			if (body?.statuses === null && body?.total_count === 0) break;
			if (!Array.isArray(body?.statuses)) throw new Error('the status response has no statuses');
			statuses.push(...body.statuses);
			if (body.statuses.length < STATUS_PAGE_SIZE) break;
		}
		return { state: combineStatuses(statuses), total: statuses.length };
	};
}

/** Combines per-context statuses: success only when every check succeeded or was skipped. */
export function combineStatuses(statuses) {
	const states = statuses.map((status) => status?.status ?? status?.state);
	if (states.some((state) => state === 'failure' || state === 'error')) return 'failure';
	if (states.every((state) => state === 'success' || state === 'skipped')) return statuses.length > 0 ? 'success' : 'pending';
	return 'pending';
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
	const openspecChanges = decision.openspecChanges.filter((name) => existsSync(`openspec/changes/${name}`));
	console.log(`code=${decision.code}: ${decision.reason}`);
	console.log(`OpenSpec changes this adds: ${openspecChanges.join(' ') || '(none)'}`);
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
