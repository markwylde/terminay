// GitHub item images (ADR-0176): uploaded attachments only, with the account token.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createGitHubForgeSource } from '../dist/index.js';

const GH = 'https://github.com';
const signal = new AbortController().signal;
const GIF = new TextEncoder().encode('GIF89a....');
const issue = {
	kind: 'issue',
	origin: GH,
	owner: 'acme',
	name: 'app',
	number: 5,
};

function source() {
	const calls = [];
	const fetch = async (url, init) => {
		calls.push({ url, authorization: init?.headers?.authorization });
		return new Response(GIF);
	};
	const value = createGitHubForgeSource({
		fetch,
		probe: { isGitHub: async () => true },
		cli: { token: async () => 'gh-token', reject() {} },
		credentials: {
			token: async () => undefined,
			reject: async () => {},
			onAvailable: () => ({ dispose() {} }),
		},
	});
	return { source: value, calls };
}

test('a user attachment is fetched with the account token', async () => {
	const { source: github, calls } = source();
	const url = `${GH}/user-attachments/assets/0b1c-22`;
	const image = await github.image(issue, url, signal);
	assert.equal(image.mediaType, 'image/gif');
	assert.deepEqual(calls, [{ url, authorization: 'bearer gh-token' }]);
	await github.image(issue, `${GH}/acme/app/assets/1/abc`, signal);
});

test('a path outside attachments is not fetched', async () => {
	const { source: github, calls } = source();
	await assert.rejects(
		github.image(issue, `${GH}/acme/app/raw/main/x.png`, signal),
		/attachments/,
	);
	await assert.rejects(
		github.image(issue, `${GH}/acme/other/assets/1/abc`, signal),
		/attachments/,
	);
	assert.equal(calls.length, 0);
});
