import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CLIENT_SERVER_COMPATIBILITY,
	FEATURE_CAPABILITIES,
} from '@terminay/protocol';
import {
	describeIncompatibility,
	describeMissingFeatures,
	describeRequiredFeatures,
	featureName,
} from './featureNames.ts';

const CAPABILITY_ID = /\b[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*\.v\d+\b/u;

test('every protocol capability has a plain name', () => {
	for (const capability of Object.values(FEATURE_CAPABILITIES)) {
		const name = featureName(capability);
		assert.ok(name, `${capability} has a name`);
		assert.doesNotMatch(name, CAPABILITY_ID);
	}
	for (const capability of CLIENT_SERVER_COMPATIBILITY.optionalCapabilities) {
		assert.ok(featureName(capability), `${capability} has a name`);
	}
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('one missing feature is named in plain words', () => {
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.serverDesktop]),
		'Server desktop is unavailable',
	);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('two missing features are both named', () => {
	assert.equal(
		describeMissingFeatures([
			FEATURE_CAPABILITIES.serverDesktop,
			FEATURE_CAPABILITIES.mcpApprovals,
		]),
		'Server desktop and MCP approvals are unavailable',
	);
	assert.equal(
		describeMissingFeatures([
			FEATURE_CAPABILITIES.serverDesktop,
			FEATURE_CAPABILITIES.hostStats,
		]),
		'Server desktop and host stats are unavailable',
	);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('more missing features name the first and count the rest', () => {
	assert.equal(
		describeMissingFeatures([
			FEATURE_CAPABILITIES.serverDesktop,
			FEATURE_CAPABILITIES.hostStats,
			FEATURE_CAPABILITIES.dictation,
		]),
		'Server desktop and 2 other features are unavailable',
	);
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.serverDesktop, 'future-thing.v3']),
		'Server desktop and 1 other feature are unavailable',
	);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('a feature with no name is counted, never shown by its id', () => {
	assert.equal(describeMissingFeatures(['future-thing.v3']), '1 feature is unavailable');
	const two = describeMissingFeatures(['future-thing.v3', 'other-thing.v2']);
	assert.equal(two, '2 features are unavailable');
	assert.doesNotMatch(two, CAPABILITY_ID);
});

test('required features a server lacks are named in plain words', () => {
	assert.equal(
		describeRequiredFeatures([FEATURE_CAPABILITIES.files]),
		'This server does not provide files. Update the server.',
	);
});

// @covers connections-and-client-hosts: Connection diagnostics in the menu
test('a plural feature takes a plural verb, and proper names keep their capital', () => {
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.hostStats]),
		'Host stats are unavailable',
	);
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.forge]),
		'Pull requests and issues are unavailable',
	);
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.serverDesktop, FEATURE_CAPABILITIES.git]),
		'Server desktop and Git are unavailable',
	);
	assert.equal(
		describeMissingFeatures([FEATURE_CAPABILITIES.serverDesktop, FEATURE_CAPABILITIES.serverDesktop]),
		'Server desktop is unavailable',
	);
});

test('nothing missing says nothing', () => {
	assert.equal(describeMissingFeatures([]), undefined);
	assert.equal(describeRequiredFeatures([]), 'This server needs updating. Update the server.');
});

test('an incompatible server is described without capability ids', () => {
	assert.equal(
		describeIncompatibility({
			reason: 'capability',
			missingRequiredCapabilities: ['files.v1', 'future-thing.v2'],
			message: 'Server 5.0.0 does not provide files.v1, future-thing.v2. Update the server.',
		}),
		'This server does not provide files and 1 other feature. Update the server.',
	);
	const protocol = 'Server 5.0.0 speaks protocol 3; this Terminay needs at least 4. Update the server.';
	assert.equal(describeIncompatibility({ reason: 'protocol', message: protocol }), protocol);
});
