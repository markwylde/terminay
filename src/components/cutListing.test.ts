import assert from 'node:assert/strict';
import test from 'node:test';
import { cutListing, cutListingCount, cutListingNote } from './cutListing.ts';

const entries = Array.from({ length: 5_000 }, () => null);

// @covers file-explorer-and-folder-tabs: A listing cut short at the limit says so
test('a cut listing states how many are shown and how many there are', () => {
	const cut = cutListing({ entries, truncated: true, total: 5_002 });
	assert.ok(cut);
	assert.equal(cutListingNote(cut), 'Showing the first 5,000 of 5,002 items.');
	assert.equal(cutListingCount(cut), '5,002 items');
});

// @covers file-explorer-and-folder-tabs: A listing cut short at the limit says so
test('a cut listing with no total states none', () => {
	const cut = cutListing({ entries, truncated: true });
	assert.ok(cut);
	assert.equal(cutListingNote(cut), 'Showing the first 5,000 items.');
	assert.equal(cutListingCount(cut), '5,000+ items');
});

// @covers file-explorer-and-folder-tabs: A directory listing shows every item up to its limit
test('a whole listing has no note', () => {
	assert.equal(
		cutListing({ entries, truncated: false, total: 5_000 }),
		undefined,
	);
});
