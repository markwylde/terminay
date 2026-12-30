import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyPreviewNavigation, previewGuestDocument } from './previewGuest.ts';

test('3.7 project assets stay opaque while http(s) stay ordinary URLs', () => {
	assert.deepEqual(classifyPreviewNavigation('https://cdn.example/font.woff2'), {
		kind: 'external',
		url: 'https://cdn.example/font.woff2',
	});
	assert.deepEqual(classifyPreviewNavigation('http://example.com/img.png'), {
		kind: 'external',
		url: 'http://example.com/img.png',
	});
	assert.equal(classifyPreviewNavigation('file:///etc/passwd').kind, 'blocked');
	assert.equal(classifyPreviewNavigation('docs/logo.png').kind, 'blocked');
});

// @covers documentation-sidebar-and-editor: Preview navigation containment
// @covers mdx-browser-runtime: Navigation, link, form, and popup governance
test('3.8 intercepts navigation and native forms while keeping fragments', () => {
	assert.deepEqual(classifyPreviewNavigation('#intro'), { kind: 'fragment', hash: '#intro' });
	assert.equal(classifyPreviewNavigation('javascript:alert(1)').kind, 'blocked');
	const html = previewGuestDocument('runtime-1', 'console.log(1);', { entries: {}, cookie: '' });
	assert.match(html, /addEventListener\('submit'/u);
	assert.match(html, /event.preventDefault/u);
	assert.match(html, /href.startsWith\('#'\)/u);
});

// @covers documentation-sidebar-and-editor: Preview navigation containment
// @covers mdx-browser-runtime: Navigation, link, form, and popup governance
test('3.9 blocks popups and routes documents versus external links', () => {
	const html = previewGuestDocument('runtime-1', 'console.log(1);', { entries: {}, cookie: '' });
	assert.match(html, /window.open=function\(\)\{return null\}/u);
	assert.match(html, /permissions.query=async\(\)=>\(\{state:'denied'/u);
	assert.deepEqual(classifyPreviewNavigation('guide.mdx'), { kind: 'document', path: 'guide.mdx' });
	assert.deepEqual(classifyPreviewNavigation('https://example.com'), {
		kind: 'external',
		url: 'https://example.com',
	});
	assert.equal(classifyPreviewNavigation('../secret.mdx').kind, 'blocked');
});

test('the guest mints its own blob URL from the inlined bundle and the bundle cannot close the script', () => {
	const bundle = 'console.log("</script><script>parent.hacked=1</script><!-- \u2028 \u2029");';
	const html = previewGuestDocument('runtime-1', bundle, { entries: {}, cookie: '' });
	// A host-minted blob URL belongs to the host origin (blob:file: on Desktop),
	// which the opaque sandbox cannot load; the guest creates its own instead.
	assert.match(html, /script\.src=URL\.createObjectURL\(new Blob\(\[/u);
	assert.doesNotMatch(html, /blob:file:/u);
	assert.equal(html.split('</script>').length, 2, 'only the guest script element closes');
	assert.doesNotMatch(html, /<!-- /u);
	assert.doesNotMatch(html, /[\u2028\u2029]/u, 'line separators are escaped');
	const literal = /const bundleSource=("(?:[^"\\]|\\.)*");/u.exec(html)?.[1];
	assert.ok(literal);
	assert.equal(JSON.parse(literal), bundle);
});

test('stored preview values cannot close the guest script either', () => {
	const html = previewGuestDocument('runtime-1', 'console.log(1);', {
		entries: { note: '</script><script>parent.hacked=1</script>' },
		cookie: 'a=</script>',
	});
	assert.equal(html.split('</script>').length, 2, 'only the guest script element closes');
	assert.match(html, /window.open=function\(\)\{return null\}/u);
});

test('the guest requests assets on its own port without changing the preview CSP', () => {
	const token = 'token"</script>\u2028\u2029';
	const html = previewGuestDocument(
		'runtime-1',
		'',
		{ entries: {}, cookie: '' },
		token,
	);
	const tokenLiteral = /const token=("(?:[^"\\]|\\.)*");/u.exec(html)?.[1];
	assert.ok(tokenLiteral);
	assert.equal(JSON.parse(tokenLiteral), token);
	assert.equal(html.split('</script>').length, 2);
	assert.doesNotMatch(html, /[\u2028\u2029]/u);
	assert.match(html, /new MessageChannel\(\)/u);
	assert.match(html, /kind:'resources',runtimeId:id,token/u);
	assert.match(html, /reader\.readAsDataURL\(blob\)/u);
	assert.equal(
		/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/u.exec(
			html,
		)?.[1],
		"default-src 'none'; script-src 'unsafe-inline' blob:; connect-src https: http:; img-src https: http: data: blob:; style-src 'unsafe-inline' https: http:; font-src https: http: data:; media-src https: http: blob:",
	);
});
