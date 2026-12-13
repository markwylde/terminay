import assert from 'node:assert/strict';
import test from 'node:test';
import {
	assertPreviewDownloadSize,
	completePreviewDownload,
	fetchPreviewDownload,
	sanitizePreviewFilename,
} from './previewDownload.ts';

// @covers mdx-browser-runtime: Governed downloads
test('4.1 and 4.2 sanitize filenames, bound size, expose cancel, and write nothing on cancel', async () => {
	assert.equal(sanitizePreviewFilename('../../etc/passwd'), '.._.._etc_passwd');
	assert.equal(sanitizePreviewFilename(''), 'download');
	assert.throws(() => assertPreviewDownloadSize(0));
	assert.throws(() => assertPreviewDownloadSize(17 * 1024 * 1024));
	const written: string[] = [];
	const cancelled = await completePreviewDownload(
		{ bytes: new Uint8Array([1, 2, 3]), filename: 'diagram.png', mimeType: 'image/png' },
		async () => 'cancelled',
	);
	assert.equal(cancelled, 'cancelled');
	assert.equal(written.length, 0);
	const saved = await completePreviewDownload(
		{ bytes: new Uint8Array([1, 2, 3]), filename: 'diagram.png', mimeType: 'image/png' },
		async (input) => {
			written.push(input.filename);
			return 'saved';
		},
	);
	assert.equal(saved, 'saved');
	assert.deepEqual(written, ['diagram.png']);
	const abort = new AbortController();
	abort.abort();
	assert.equal(
		await completePreviewDownload(
			{ bytes: new Uint8Array([1]), filename: 'a.bin', mimeType: 'application/octet-stream' },
			async () => {
				written.push('should-not-write');
				return 'saved';
			},
			abort.signal,
		),
		'cancelled',
	);
});

// @covers mdx-browser-runtime: Anonymous host download requests
test('#1016 the host fetches a preview download anonymously', async () => {
	const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
	const fetcher = (async (url: string, init?: RequestInit) => {
		calls.push({ url, init });
		return new Response(new Uint8Array([1, 2, 3]), {
			headers: { 'content-type': 'application/pdf' },
		});
	}) as typeof fetch;
	const download = await fetchPreviewDownload(
		'https://example.com/files/report.pdf',
		undefined,
		undefined,
		fetcher,
	);
	assert.equal(calls.length, 1);
	assert.equal(calls[0]?.init?.credentials, 'omit');
	assert.equal(calls[0]?.init?.referrerPolicy, 'no-referrer');
	assert.equal(download.filename, 'report.pdf');
	assert.equal(download.mimeType, 'application/pdf');
	assert.deepEqual([...download.bytes], [1, 2, 3]);
});

test('#1016 a failed or oversized download fetch is refused', async () => {
	const failing = (async () => new Response('no', { status: 403 })) as typeof fetch;
	await assert.rejects(
		fetchPreviewDownload('https://example.com/x', undefined, undefined, failing),
		/failed \(403\)/u,
	);
	const huge = (async () =>
		new Response('x', { headers: { 'content-length': String(17 * 1024 * 1024) } })) as typeof fetch;
	await assert.rejects(
		fetchPreviewDownload('https://example.com/x', undefined, undefined, huge),
		/16 MiB/u,
	);
});

test('#1016 a download without a length stops reading once it passes the limit', async () => {
	let pulled = 0;
	let cancelled = false;
	const chunk = new Uint8Array(1024 * 1024);
	const endless = (async () =>
		new Response(
			new ReadableStream<Uint8Array>({
				pull(controller) {
					pulled += 1;
					controller.enqueue(chunk);
				},
				cancel() {
					cancelled = true;
				},
			}),
		)) as typeof fetch;
	await assert.rejects(
		fetchPreviewDownload('https://example.com/endless', undefined, undefined, endless),
		/16 MiB/u,
	);
	assert.ok(pulled <= 18, `read ${pulled} MiB`);
	assert.equal(cancelled, true);
});

test('#1016 download names, empty bodies and cancellation', async () => {
	const named = (disposition: string) =>
		(async () => new Response('x', { headers: { 'content-disposition': disposition } })) as typeof fetch;
	const name = async (disposition: string) =>
		(await fetchPreviewDownload('https://example.com/f/fallback.bin', undefined, undefined, named(disposition))).filename;
	assert.equal(await name('attachment; filename="100%report.pdf"'), '100%report.pdf');
	assert.equal(await name("attachment; filename*=UTF-8''caf%C3%A9.txt"), 'café.txt');
	assert.equal(await name("attachment; filename*=UTF-8''bad%E0.txt; filename=\"plain.txt\""), 'plain.txt');
	assert.equal(await name('inline'), 'fallback.bin');
	assert.equal(
		(await fetchPreviewDownload('https://example.com/f/x', 'chosen.txt', undefined, named('attachment; filename="other.txt"'))).filename,
		'chosen.txt',
	);
	const empty = (async () => new Response('')) as typeof fetch;
	await assert.rejects(fetchPreviewDownload('https://example.com/e', undefined, undefined, empty), /empty/u);
	const controller = new AbortController();
	const slow = (async () => {
		controller.abort();
		return new Response('x');
	}) as typeof fetch;
	await assert.rejects(fetchPreviewDownload('https://example.com/s', undefined, controller.signal, slow), /cancelled/u);
});
