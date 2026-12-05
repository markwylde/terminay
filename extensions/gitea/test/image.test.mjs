// Gitea item images (ADR-0176): attachments only, with the account token, bounded.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGiteaForgeSource } from '../dist/index.js';

const A = 'https://git.example.net';
const signal = new AbortController().signal;
const PNG = new Uint8Array([
	0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7,
]);
const issue = {
	kind: 'issue',
	origin: A,
	owner: 'acme',
	name: 'app',
	number: 877,
};

function source(
	answer = () =>
		new Response(PNG, { headers: { 'content-type': 'image/png' } }),
) {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url, authorization: init?.headers?.authorization });
		return answer(url);
	};
	const value = createGiteaForgeSource({
		fetch,
		probe: { isGitea: async () => true },
		tea: { token: async () => 'ta', reject() {} },
		credentials: {
			token: async () => undefined,
			reject: async () => {},
			onAvailable: () => ({ dispose() {} }),
		},
	});
	return { source: value, calls };
}

test('a repository attachment is fetched with the account token', async () => {
	const { source: gitea, calls } = source();
	const image = await gitea.image(
		issue,
		`${A}/acme/app/attachments/943b`,
		signal,
	);
	assert.equal(image.mediaType, 'image/png');
	assert.deepEqual([...image.bytes], [...PNG]);
	assert.deepEqual(calls, [
		{ url: `${A}/acme/app/attachments/943b`, authorization: 'token ta' },
	]);
	await gitea.image(issue, `${A}/attachments/943b`, signal);
	assert.equal(calls.length, 2);
});

test('a path outside attachments, another repository, or another origin is not fetched', async () => {
	const { source: gitea, calls } = source();
	for (const url of [
		`${A}/acme/app/raw/branch/main/x.png`,
		`${A}/acme/secret/attachments/11aa`,
		`${A}/acme/app/attachments/`,
		`https://evil.example/acme/app/attachments/1`,
	])
		await assert.rejects(gitea.image(issue, url, signal), /attachments/, url);
	assert.equal(calls.length, 0);
});

test('an SVG, a refusal, or an image over 4 MiB is refused', async () => {
	const svg = source(
		() =>
			new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
	);
	await assert.rejects(
		svg.source.image(issue, `${A}/attachments/1`, signal),
		/PNG, JPEG, GIF or WebP/,
	);
	const missing = source(() => new Response('no', { status: 404 }));
	await assert.rejects(
		missing.source.image(issue, `${A}/attachments/1`, signal),
		/404/,
	);
	const big = new Uint8Array(4 * 1024 * 1024 + 1);
	big.set(PNG);
	const large = source(() => new Response(big));
	await assert.rejects(
		large.source.image(issue, `${A}/attachments/1`, signal),
		/4 MiB/,
	);
});
