import assert from 'node:assert/strict';
import test from 'node:test';
import { askConfirm } from '../dist/dialogs.js';

test('with no provider mounted, askConfirm answers no and opens no browser box', async () => {
	const original = globalThis.confirm;
	let asked = 0;
	try {
		globalThis.confirm = () => {
			asked += 1;
			return true;
		};
		assert.equal(await askConfirm({ title: 'Delete build.log?', body: 'The file is permanently removed.', verb: 'Delete' }), false);
		assert.equal(asked, 0);
	} finally {
		globalThis.confirm = original;
	}
});
