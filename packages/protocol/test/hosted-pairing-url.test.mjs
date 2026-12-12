import assert from 'node:assert/strict';
import test from 'node:test';
import {
	classifyPairingOrigin,
	formatHostedPairingUrl,
	managerOriginFromSessionOrigin,
	parseHostedEndpoints,
	parseHostedPairingUrl,
} from '../dist/index.js';

// @covers remote-access: Remote access model and vocabulary
test('hosted pairing URLs are advertised on the manager origin', () => {
	const href = formatHostedPairingUrl({
		fragment: 'secret-token-that-must-not-be-stored-12',
		hostName: 'Studio-Mac.local',
		managerOrigin: 'https://app.terminay.com',
		sessionId: 'abc12345def67890abc12345def67890',
	});
	const url = new URL(href);
	assert.equal(url.origin, 'https://app.terminay.com');
	assert.equal(url.pathname, '/');
	assert.equal(url.searchParams.get('s'), 'abc12345def67890abc12345def67890');
	assert.equal(url.searchParams.get('hostName'), 'Studio-Mac');
	assert.equal(url.hash.slice(1), 'secret-token-that-must-not-be-stored-12');
	assert.equal(url.searchParams.has('pairingToken'), false);
});

// @covers remote-access: Opening a hosted pairing link
test('opening a manager pairing URL reconstructs the session enrollment href', () => {
	const parsed = parseHostedPairingUrl(
		'https://app.terminay.com/?s=abc12345def67890abc12345def67890&hostName=Studio-Mac#secret-token-that-must-not-be-stored-12',
	);
	assert.equal(
		parsed.origin,
		'https://abc12345def67890abc12345def67890.terminay.com',
	);
	assert.equal(parsed.sessionId, 'abc12345def67890abc12345def67890');
	assert.equal(parsed.label, 'Studio-Mac');
	assert.equal(
		parsed.href,
		'https://abc12345def67890abc12345def67890.terminay.com/v1/?hostName=Studio-Mac#secret-token-that-must-not-be-stored-12',
	);
	assert.equal(parsed.managerHref.includes('app.terminay.com'), true);
	assert.equal(parsed.managerHref.includes(parsed.fragment), true);
});

test('legacy session-origin pairing URLs still parse to the same session origin', () => {
	const parsed = parseHostedPairingUrl(
		'https://abc12345def67890abc12345def67890.terminay.com/v1/?hostName=Studio-Mac#secret-token-that-must-not-be-stored-12',
	);
	assert.equal(
		parsed.origin,
		'https://abc12345def67890abc12345def67890.terminay.com',
	);
	assert.equal(new URL(parsed.managerHref).origin, 'https://app.terminay.com');
});

test('manager origin comes from the endpoints whose template matched', () => {
	const local = parseHostedEndpoints({
		appServer: 'https://app.terminay.com:8443',
		sessionServer: 'https://<session>.terminay.com:8443',
	});
	assert.equal(
		managerOriginFromSessionOrigin(
			'https://abc12345def67890abc12345def67890.terminay.com:8443',
			local,
		),
		'https://app.terminay.com:8443',
	);
	assert.equal(
		managerOriginFromSessionOrigin(
			'http://abc12345def67890abc12345def67890.localhost:18080',
		),
		'http://localhost:18080',
	);
	const parsed = parseHostedPairingUrl(
		'https://app.terminay.com:8443/?s=abc12345def67890abc12345def67890#secret-token-that-must-not-be-stored-12',
		local,
	);
	assert.equal(
		parsed.origin,
		'https://abc12345def67890abc12345def67890.terminay.com:8443',
	);
	// Without those endpoints the port-8443 origins are nobody's manager.
	assert.throws(() =>
		managerOriginFromSessionOrigin(
			'https://abc12345def67890abc12345def67890.terminay.com:8443',
		),
	);
});

const SECRET = 'secret-token-that-must-not-be-stored-12';

test('every hosted and manager link is classified as hosted', () => {
	for (const link of [
		`https://app.terminay.com/?s=abc12345def67890abc12345def67890#${SECRET}`,
		`https://abc12345def67890abc12345def67890.terminay.com/v1/#${SECRET}`,
		`http://abc12345def67890abc12345def67890.localhost:18080/v1/#${SECRET}`,
		`http://localhost:18080/?s=abc12345def67890abc12345def67890#${SECRET}`,
	]) {
		assert.equal(parseHostedPairingUrl(link).class, 'hosted', link);
	}
});

test('a standalone server link keeps its literal origin and carries no session id', () => {
	const parsed = parseHostedPairingUrl(
		`https://box.example.test:8443/v1/?hostName=Studio-Mac#${SECRET}`,
	);
	assert.equal(parsed.class, 'direct');
	// The origin an operator pointed at their own box is used exactly as written.
	assert.equal(parsed.origin, 'https://box.example.test:8443');
	assert.equal(parsed.sessionId, '');
	assert.equal(parsed.hostName, 'Studio-Mac');
	assert.equal(parsed.label, 'Studio-Mac');
	assert.equal(parsed.fragment, SECRET);
	assert.equal(
		parsed.href,
		`https://box.example.test:8443/v1/?hostName=Studio-Mac#${SECRET}`,
	);
	// There is no separate connection manager beside a self-hosted endpoint.
	assert.equal(parsed.managerHref, parsed.href);

	// A hostname short enough to have no session-id shape still works, as does
	// an IP literal, because nothing is derived from the hostname.
	assert.equal(
		parseHostedPairingUrl(`https://box/v1/#${SECRET}`).origin,
		'https://box',
	);
	const byAddress = parseHostedPairingUrl(
		`https://203.0.113.4:8443/v1/#${SECRET}`,
	);
	assert.equal(byAddress.class, 'direct');
	assert.equal(byAddress.origin, 'https://203.0.113.4:8443');
	assert.equal(byAddress.label, '203.0.113.4:8443');
});

test('direct loopback pairing links stay direct while embedded loopback links stay hosted', () => {
	for (const host of ['localhost', '127.0.0.1', '[::1]']) {
		const parsed = parseHostedPairingUrl(
			`https://${host}:9443/v1/?hostName=container#${SECRET}`,
		);
		assert.equal(parsed.class, 'direct', host);
		assert.equal(parsed.origin, `https://${host}:9443`, host);
		assert.equal(classifyPairingOrigin(parsed.origin), 'direct', host);
	}
	assert.equal(classifyPairingOrigin('http://localhost:9443'), 'hosted');
	assert.equal(
		parseHostedPairingUrl(
			`http://abc12345def67890abc12345def67890.localhost:9443/v1/#${SECRET}`,
		).class,
		'hosted',
	);
});

test('direct links are rejected without HTTPS, the /v1/ path, or a fragment', () => {
	assert.throws(
		() => parseHostedPairingUrl(`http://box.example.test:8443/v1/#${SECRET}`),
		/HTTPS or loopback HTTP/u,
	);
	assert.throws(
		() => parseHostedPairingUrl(`https://box.example.test:8443/#${SECRET}`),
		/pairing link/u,
	);
	assert.throws(
		() =>
			parseHostedPairingUrl(`https://box.example.test:8443/signal#${SECRET}`),
		/pairing link/u,
	);
	assert.throws(
		() => parseHostedPairingUrl('https://box.example.test:8443/v1/'),
		/fragment|pairing link|secret/iu,
	);
	// A secret must never be reachable from the query string.
	assert.throws(
		() =>
			parseHostedPairingUrl(
				`https://box.example.test:8443/v1/?pairingToken=leaked#${SECRET}`,
			),
		/fragment/u,
	);
	assert.throws(
		() =>
			parseHostedPairingUrl(`https://user:pass@box.example.test/v1/#${SECRET}`),
		/credentials/u,
	);
	assert.throws(
		() => parseHostedPairingUrl('not a url'),
		/complete Terminay pairing link/u,
	);
});

test('an origin classifies the same way for pairing and for reconnect', () => {
	// Pairing reads the class off the link; reconnect only has the saved
	// origin. They must agree, or a device pairs with an endpoint it can never
	// reach again.
	for (const [origin, expected] of [
		['https://app.terminay.com', 'hosted'],
		['https://abc12345def67890abc12345def67890.terminay.com', 'hosted'],
		['http://abc12345def67890abc12345def67890.localhost:18080', 'hosted'],
		['http://127.0.0.1:4321', 'hosted'],
		['https://localhost:9443', 'direct'],
		['https://127.0.0.1:9443', 'direct'],
		['https://[::1]:9443', 'direct'],
		['https://box.example.test:8443', 'direct'],
		['https://203.0.113.4:8443', 'direct'],
		['https://box', 'direct'],
	]) {
		assert.equal(classifyPairingOrigin(origin), expected, origin);
	}

	for (const link of [
		`https://box.example.test:8443/v1/#${SECRET}`,
		`https://abc12345def67890abc12345def67890.terminay.com/v1/#${SECRET}`,
		`https://app.terminay.com/?s=abc12345def67890abc12345def67890#${SECRET}`,
	]) {
		const parsed = parseHostedPairingUrl(link);
		assert.equal(classifyPairingOrigin(parsed.origin), parsed.class, link);
	}
});

// @covers remote-access: Pairing credential security invariants
test('pairing secrets are rejected in the query', () => {
	assert.throws(
		() =>
			parseHostedPairingUrl(
				'https://app.terminay.com/?s=abc12345def67890abc12345def67890&pairingToken=leaked#secret-token-that-must-not-be-stored-12',
			),
		/fragment/,
	);
	assert.throws(
		() =>
			parseHostedPairingUrl(
				'https://app.terminay.com/v1/#secret-token-that-must-not-be-stored-12',
			),
		/pairing link/,
	);
});

const PREVIEW = parseHostedEndpoints({
	appServer: 'https://app-pr123.dev.terminay.com',
	sessionServer: 'https://<session>-pr123.dev.terminay.com',
});
const ID = 'abc12345def67890abc12345def67890';

test('a preview manager link frames the preview session origin', () => {
	const href = formatHostedPairingUrl({
		fragment: SECRET,
		managerOrigin: PREVIEW.appServer,
		sessionId: ID,
	});
	const parsed = parseHostedPairingUrl(href, PREVIEW);
	assert.equal(parsed.class, 'hosted');
	assert.equal(parsed.sessionId, ID);
	assert.equal(parsed.origin, `https://${ID}-pr123.dev.terminay.com`);
	assert.equal(new URL(parsed.managerHref).origin, PREVIEW.appServer);
	assert.equal(
		managerOriginFromSessionOrigin(parsed.origin, PREVIEW),
		PREVIEW.appServer,
	);
	assert.equal(classifyPairingOrigin(parsed.origin, PREVIEW), 'hosted');
	assert.equal(classifyPairingOrigin(PREVIEW.appServer, PREVIEW), 'hosted');
});

test('a session-origin link under preview endpoints recovers the id', () => {
	const parsed = parseHostedPairingUrl(
		`https://${ID}-pr123.dev.terminay.com/v1/#${SECRET}`,
		PREVIEW,
	);
	assert.equal(parsed.class, 'hosted');
	assert.equal(parsed.sessionId, ID);
	assert.equal(new URL(parsed.managerHref).origin, PREVIEW.appServer);
});

test('a client configured for a preview still recognises production', () => {
	const parsed = parseHostedPairingUrl(
		`https://app.terminay.com/?s=${ID}#${SECRET}`,
		PREVIEW,
	);
	assert.equal(parsed.origin, `https://${ID}.terminay.com`);
	assert.equal(
		classifyPairingOrigin(`https://${ID}.terminay.com`, PREVIEW),
		'hosted',
	);
});

test('a manager the client is not configured for is never trusted as a manager', () => {
	// Without the preview endpoints the link is not a manager link, so no
	// session origin is ever derived from it.
	assert.throws(
		() =>
			parseHostedPairingUrl(
				`https://app-pr123.dev.terminay.com/?s=${ID}#${SECRET}`,
			),
		/pairing link/u,
	);
	// Arbitrary app.* hosts are not managers either.
	assert.throws(
		() => parseHostedPairingUrl(`https://app.example.test/?s=${ID}#${SECRET}`),
		/pairing link/u,
	);
	assert.equal(
		classifyPairingOrigin(`https://${ID}-pr123.dev.terminay.com`),
		'direct',
	);
});
