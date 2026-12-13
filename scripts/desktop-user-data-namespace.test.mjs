import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';

import { resolveDesktopUserDataPath } from '../electron/userDataNamespace.ts';

// @covers connections-and-client-hosts: Desktop user-data namespace isolation
// @covers server-owned-workspace-state: Development data root isolation
test('source development cannot share the installed Terminay authority by default', () => {
	const appDataPath = path.resolve('/tmp/terminay-app-data');
	assert.equal(
		resolveDesktopUserDataPath({ appDataPath, isPackaged: false }),
		path.join(appDataPath, 'Terminay Development'),
	);
	assert.equal(
		resolveDesktopUserDataPath({ appDataPath, isPackaged: true }),
		undefined,
	);
});

test('a locally packaged development build remains isolated from the installed release profile', () => {
	const appDataPath = path.resolve('/tmp/terminay-app-data');
	assert.equal(
		resolveDesktopUserDataPath({
			appDataPath,
			isDevelopmentBuild: true,
			isPackaged: true,
		}),
		path.join(appDataPath, 'Terminay Development'),
	);
});

// @covers connections-and-client-hosts: Desktop user-data namespace isolation
test('an explicit isolated profile takes precedence in every composition', () => {
	const customPath = path.resolve('/tmp/terminay-explicit-profile');
	for (const isPackaged of [false, true]) {
		assert.equal(
			resolveDesktopUserDataPath({
				appDataPath: path.resolve('/tmp/terminay-app-data'),
				customPath: `  ${customPath}  `,
				isPackaged,
			}),
			customPath,
		);
	}
});
