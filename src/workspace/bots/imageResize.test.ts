import assert from 'node:assert/strict';
import test from 'node:test';
import {
	fitImageSize,
	nextImageScale,
	resizedImageName,
} from './imageResize.ts';

test('a size within the canvas bounds is kept, and larger ones keep their shape', () => {
	assert.deepEqual(fitImageSize(4000, 3000), { width: 4000, height: 3000 });
	const photo = fitImageSize(8064, 6048);
	assert.ok(photo.width * photo.height <= 16_000_000);
	const square = fitImageSize(5335, 5331);
	assert.ok(square.width * square.height <= 16_000_000);
	assert.ok(Math.abs(photo.width / photo.height - 4 / 3) < 0.01);
	assert.deepEqual(fitImageSize(16000, 100), { width: 8000, height: 50 });
	assert.deepEqual(fitImageSize(80000, 1), { width: 8000, height: 1 });
});

test('each size step shrinks, and by more the further over the limit it was', () => {
	assert.equal(nextImageScale(101, 100), 0.85);
	assert.ok(nextImageScale(400, 100) < 0.5);
	assert.ok(nextImageScale(400, 100) > 0.4);
});

test('a resized name follows its actual type', () => {
	assert.equal(resizedImageName('shot.png', 'image/webp'), 'shot.webp');
	assert.equal(resizedImageName('a.b.jpeg', 'image/jpeg'), 'a.b.jpg');
	assert.equal(resizedImageName('noext', 'image/webp'), 'noext.webp');
	assert.equal(
		resizedImageName('Report v1.2 final', 'image/webp'),
		'Report v1.2 final.webp',
	);
	assert.equal(resizedImageName('.png', 'image/webp'), 'image.webp');
	const long = resizedImageName('é'.repeat(128), 'image/webp');
	assert.ok(new TextEncoder().encode(long).length <= 256);
	assert.ok(long.endsWith('é.webp'));
	assert.equal(resizedImageName('.hidden', 'image/png'), '.hidden.png');
});
