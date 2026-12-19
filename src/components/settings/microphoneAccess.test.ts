import assert from 'node:assert/strict';
import test from 'node:test';
import {
	accessAfterFailure,
	accessAfterListing,
	canAskForMicrophone,
	microphoneOffReason,
} from './microphoneAccess.ts';

test('a refused request is blocked, missing, in use or failed by what the platform answered', () => {
	const failed = (name: string) => accessAfterFailure(new DOMException('No', name));
	assert.equal(failed('NotAllowedError'), 'blocked');
	assert.equal(failed('SecurityError'), 'blocked');
	assert.equal(failed('NotFoundError'), 'missing');
	assert.equal(failed('NotReadableError'), 'in-use');
	assert.equal(failed('AbortError'), 'failed');
	assert.equal(accessAfterFailure('no'), 'failed');
	assert.equal(accessAfterFailure(undefined), 'failed');
});

test('a named microphone proves access, and an unnamed one does not', () => {
	assert.equal(accessAfterListing('not-granted', undefined, ['Desk']), 'granted');
	assert.equal(accessAfterListing('not-granted', undefined, ['']), 'not-granted');
	assert.equal(accessAfterListing('not-granted', 'blocked', []), 'blocked');
	assert.equal(accessAfterListing('blocked', 'granted', []), 'granted');
});

test('looking again without asking keeps what was known', () => {
	assert.equal(accessAfterListing('granted', undefined, []), 'granted');
	assert.equal(accessAfterListing('missing', undefined, []), 'missing');
});

test('microphones that lost their names mean access was taken away', () => {
	assert.equal(accessAfterListing('granted', undefined, ['']), 'not-granted');
	assert.equal(accessAfterListing('granted', 'granted', ['']), 'granted');
});

// @covers dictation: The Microphone setting says why it is off and offers access
test('every state without access has its own reason, and asks unless nobody can answer', () => {
	const off = ['not-granted', 'blocked', 'missing', 'in-use', 'failed', 'unreachable'] as const;
	const reasons = off.map(microphoneOffReason);
	assert.equal(new Set(reasons).size, off.length);
	for (const access of off) {
		assert.ok(microphoneOffReason(access));
		assert.equal(canAskForMicrophone(access), access !== 'unreachable');
		assert.equal(/Allow access/u.test(microphoneOffReason(access) ?? ''), access !== 'unreachable');
	}
	assert.equal(microphoneOffReason('granted'), undefined);
	assert.equal(canAskForMicrophone('granted'), false);
});
