import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { GENERATED_FILE, generate } from './build-message-mdx-guest.mjs';

test('the committed script of a message’s MDX frame matches its source and React', async () => {
	assert.equal(
		await readFile(GENERATED_FILE, 'utf8'),
		await generate(),
		'guest.generated.ts is out of date; run node scripts/build-message-mdx-guest.mjs',
	);
});
