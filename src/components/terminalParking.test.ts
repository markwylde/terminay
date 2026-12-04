import assert from 'node:assert/strict';
import test from 'node:test';
import {
	holdsTerminalAttachment,
	shouldParkOffscreenTerminals,
} from './terminalParking.ts';

test('a connection parks off-screen terminals only when it is known to be remote', () => {
	assert.equal(shouldParkOffscreenTerminals(undefined), false);
	assert.equal(
		shouldParkOffscreenTerminals({ profile: { isLocal: true } }),
		false,
	);
	assert.equal(
		shouldParkOffscreenTerminals({ profile: { isLocal: false } }),
		true,
	);
	// A phone's hosted session has a host context and no connection menu.
	assert.equal(shouldParkOffscreenTerminals({}), true);
});

test('a terminal holds its attachment while on screen, or always where nothing parks', () => {
	const cases = [
		[true, true, true, true],
		[true, true, false, false],
		[true, false, true, false],
		[true, false, false, false],
		[false, false, false, true],
		[false, true, false, true],
	] as const;
	for (const [park, workspaceVisible, panelVisible, expected] of cases)
		assert.equal(
			holdsTerminalAttachment({
				parkOffscreenTerminals: park,
				workspaceVisible,
				panelVisible,
			}),
			expected,
			`park=${park} workspace=${workspaceVisible} panel=${panelVisible}`,
		);
});
