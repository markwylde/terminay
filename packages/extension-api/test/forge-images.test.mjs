// Forge item images (ADR-0176): request checks, answer bounds, and the URLs an item refers to.
import assert from 'node:assert/strict';
import test from 'node:test';
import {
	FORGE_IMAGE_MAX_BYTES,
	canonicalForgeUrl,
	forgeImageMediaType,
	forgeReferencedUrls,
	resolveForgeUrl,
	validateForgeImage,
	validateForgeImageRequest,
} from '../dist/index.js';

const reference = {
	kind: 'issue',
	origin: 'https://git.example.net',
	owner: 'acme',
	name: 'app',
	number: 877,
};
const png = (size = 16) => {
	const bytes = new Uint8Array(size);
	bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
	return bytes;
};

// @covers forge-sources: Forge item images
test("an image request must be credential-free HTTPS on the item's origin", () => {
	assert.equal(
		validateForgeImageRequest(
			reference,
			'https://git.example.net/acme/app/attachments/1',
		).ok,
		true,
	);
	assert.equal(
		validateForgeImageRequest(reference, 'https://evil.example/x.png').ok,
		false,
	);
	assert.equal(
		validateForgeImageRequest(
			reference,
			'http://git.example.net/acme/app/attachments/1',
		).ok,
		false,
	);
	assert.equal(
		validateForgeImageRequest(reference, 'https://user:pw@git.example.net/x')
			.ok,
		false,
	);
	assert.equal(validateForgeImageRequest(reference, 42).ok, false);
});

// @covers forge-sources: Forge image answers are bounded
test('an image answer must be a bounded raster image whose bytes match its type', () => {
	assert.equal(
		validateForgeImage({ mediaType: 'image/png', bytes: png() }).ok,
		true,
	);
	assert.equal(
		validateForgeImage({
			mediaType: 'image/svg+xml',
			bytes: new TextEncoder().encode('<svg/>'),
		}).ok,
		false,
	);
	assert.equal(
		validateForgeImage({ mediaType: 'image/jpeg', bytes: png() }).ok,
		false,
		'signature mismatch',
	);
	assert.equal(
		validateForgeImage({ mediaType: 'image/png', bytes: new Uint8Array(0) }).ok,
		false,
	);
	assert.equal(
		validateForgeImage({
			mediaType: 'image/png',
			bytes: png(FORGE_IMAGE_MAX_BYTES + 1),
		}).ok,
		false,
	);
	assert.equal(
		validateForgeImage({ mediaType: 'image/png', bytes: [0x89] }).ok,
		false,
	);
	const webp = new Uint8Array(16);
	webp.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
	assert.equal(
		validateForgeImage({ mediaType: 'image/webp', bytes: webp }).ok,
		true,
	);
});

test('a Content-Type names an accepted media type only without its parameters', () => {
	assert.equal(forgeImageMediaType('image/PNG; charset=binary'), 'image/png');
	assert.equal(forgeImageMediaType('image/svg+xml'), undefined);
	assert.equal(forgeImageMediaType(null), undefined);
});

test('targets resolve against the repository and only HTTPS survives', () => {
	assert.equal(
		resolveForgeUrl(reference, 'attachments/943b'),
		'https://git.example.net/acme/app/attachments/943b',
	);
	assert.equal(
		resolveForgeUrl(reference, '/attachments/943b'),
		'https://git.example.net/attachments/943b',
	);
	assert.equal(
		resolveForgeUrl(reference, 'https://images.example.org/c.png'),
		'https://images.example.org/c.png',
	);
	assert.equal(resolveForgeUrl(reference, 'javascript:alert(1)'), undefined);
	assert.equal(
		resolveForgeUrl(reference, 'data:image/png;base64,AAAA'),
		undefined,
	);
	assert.equal(resolveForgeUrl(reference, 'http://plain.example/x'), undefined);
});

test('the referenced URLs are every src, inline target, and definition, resolved', () => {
	const urls = forgeReferencedUrls(reference, [
		'<img width="1648" alt="shot.png" src="attachments/943b">',
		'![chart](https://images.example.org/c.png) and [log](attachments/7c1 "title")',
		'[ref]: </attachments/defined>',
		"<img src='attachments/a&amp;b'>",
		'![paren](attachments/a_(1).png)',
	]);
	for (const expected of [
		'https://git.example.net/acme/app/attachments/943b',
		'https://images.example.org/c.png',
		'https://git.example.net/acme/app/attachments/7c1',
		'https://git.example.net/attachments/defined',
		'https://git.example.net/acme/app/attachments/a&b',
		'https://git.example.net/acme/app/attachments/a_(1).png',
	])
		assert.ok(urls.has(canonicalForgeUrl(expected)), expected);
	assert.ok(
		!urls.has(
			canonicalForgeUrl('https://git.example.net/acme/secret/attachments/11aa'),
		),
	);
});

test('two spellings of one URL share a canonical form', () => {
	assert.equal(
		canonicalForgeUrl('https://git.example.net/a%5Bb%5D'),
		canonicalForgeUrl('https://git.example.net/a[b]'),
	);
});

test("adjacent images, linked badges, and quoted definitions are all referenced", () => {
  const urls = forgeReferencedUrls(reference, [
    "![a](attachments/1)![b](attachments/2)",
    "[![c](attachments/3)](x)[![d](attachments/4)](y)",
    "> ![e][r]\n>\n> [r]: attachments/5",
  ]);
  for (const id of [1, 2, 3, 4, 5])
    assert.ok(urls.has(canonicalForgeUrl(`https://git.example.net/acme/app/attachments/${id}`)), String(id));
});
