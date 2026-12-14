import assert from 'node:assert/strict';
import test from 'node:test';
import { requestReleaseNotes } from './release-notes-openrouter.mjs';

test('release notes use the bounded OpenRouter HTTP contract directly', async () => {
	let request;
	const notes = await requestReleaseNotes({
		apiKey: 'test-key',
		instructions: 'Only use this release range.',
		message: 'v1.0.0..v1.0.1',
		fetchImpl: async (url, init) => {
			request = { url, init };
			return new Response(
				JSON.stringify({
					choices: [
						{
							finish_reason: 'stop',
							message: {
								content:
									'Intro.\n\n## Fixes\n\n### UI\n- Kept context visible.',
							},
						},
					],
				}),
				{ status: 200 },
			);
		},
	});
	assert.equal(request.url, 'https://openrouter.ai/api/v1/chat/completions');
	assert.equal(request.init.headers.Authorization, 'Bearer test-key');
	assert.equal(
		JSON.parse(request.init.body).messages[1].content,
		'v1.0.0..v1.0.1',
	);
	assert.equal(JSON.parse(request.init.body).max_tokens, 8_000);
	assert.match(notes, /## Fixes/);
});

// @covers forge-release-distribution: Generated release notes
test('release notes reject a truncated reply instead of publishing it', async () => {
	await assert.rejects(
		requestReleaseNotes({
			apiKey: 'test-key',
			instructions: 'rules',
			message: 'range',
			fetchImpl: async () =>
				new Response(
					JSON.stringify({
						choices: [
							{
								finish_reason: 'length',
								message: {
									content: 'Intro.\n\n## Bots\n\n### Bot runtime\n- Rec',
								},
							},
						],
					}),
					{ status: 200 },
				),
		}),
		/truncat|length|finish/i,
	);
});

// @covers forge-release-distribution: Generated release notes
test('release notes reject a reply whose completion is unconfirmed', async () => {
	await assert.rejects(
		requestReleaseNotes({
			apiKey: 'test-key',
			instructions: 'rules',
			message: 'range',
			fetchImpl: async () =>
				new Response(
					JSON.stringify({
						choices: [
							{
								message: {
									content: 'Intro.\n\n## Fixes\n\n### UI\n- Fixed.',
								},
							},
						],
					}),
					{ status: 200 },
				),
		}),
		/finish_reason: missing/,
	);
});

// @covers forge-release-distribution: Generated release notes
test('release notes accept a reply the provider finished', async () => {
	const notes = await requestReleaseNotes({
		apiKey: 'test-key',
		instructions: 'rules',
		message: 'range',
		fetchImpl: async () =>
			new Response(
				JSON.stringify({
					choices: [
						{
							finish_reason: 'stop',
							message: {
								content: 'Intro.\n\n## Fixes\n\n### UI\n- Fixed.',
							},
						},
					],
				}),
				{ status: 200 },
			),
	});
	assert.match(notes, /## Fixes/);
});

test('release notes reject provider failures and malformed markdown', async () => {
	await assert.rejects(
		requestReleaseNotes({
			apiKey: 'test-key',
			instructions: 'rules',
			message: 'range',
			fetchImpl: async () => new Response('unavailable', { status: 503 }),
		}),
		/HTTP 503/,
	);
	await assert.rejects(
		requestReleaseNotes({
			apiKey: 'test-key',
			instructions: 'rules',
			message: 'range',
			fetchImpl: async () =>
				new Response(
					JSON.stringify({
						choices: [
							{
								finish_reason: 'stop',
								message: { content: 'not structured markdown' },
							},
						],
					}),
					{ status: 200 },
				),
		}),
		/required structure/,
	);
});
