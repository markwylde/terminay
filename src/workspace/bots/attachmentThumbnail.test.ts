import assert from 'node:assert/strict';
import test from 'node:test';
import { thumbnailSize } from './attachmentThumbnail.ts';

// @covers bot-message-log: Image attachments show as fixed-size thumbnails
test('the longer side of a thumbnail is 100px and the shape is the picture’s own', () => {
	for (const [width, height, shown] of [
		[1200, 800, [100, 67]],
		[800, 1200, [67, 100]],
		[640, 640, [100, 100]],
		[16, 16, [100, 100]],
		[5000, 3000, [100, 60]],
		[3000, 100, [100, 3]],
		[100, 3000, [3, 100]],
		[9000, 1, [100, 1]],
	] as const) {
		const size = thumbnailSize({ width, height });
		assert.deepEqual([size.width, size.height], shown, `${width}x${height}`);
	}
});

test('a picture without a usable size gets a square', () => {
	for (const [width, height] of [
		[0, 0],
		[10, 0],
		[Number.NaN, 5],
		[Number.POSITIVE_INFINITY, 5],
	] as const)
		assert.deepEqual(thumbnailSize({ width, height }), {
			width: 100,
			height: 100,
		});
});
