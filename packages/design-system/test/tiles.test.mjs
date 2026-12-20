import assert from 'node:assert/strict';
import test from 'node:test';
import { placeTiles } from '../dist/tiles.js';

const SIZES = ['small', 'wide', 'tall'];

/** The grid as rows of tile numbers, so a layout reads as it is drawn. */
function draw(sizes, columns) {
	const rows = [];
	placeTiles(sizes, columns).forEach((place, index) => {
		for (let row = place.row; row < place.row + place.rows; row += 1) {
			rows[row] ??= Array(columns).fill('.');
			for (let column = place.column; column < place.column + place.columns; column += 1) {
				assert.equal(rows[row][column], '.', `${sizes} in ${columns}: two tiles in one cell`);
				rows[row][column] = String(index + 1);
			}
		}
	});
	return rows.map((row) => row.join(''));
}

// @covers design-system: A tile grid has no holes
test('a tile grows into the cells the next one could not use', () => {
	assert.deepEqual(draw(['wide', 'wide'], 3), ['111', '222']);
	assert.deepEqual(draw(['wide', 'small', 'small'], 3), ['112', '333']);
	assert.deepEqual(draw(['small', 'tall', 'wide'], 3), ['122', '122', '333']);
	assert.deepEqual(draw(['small', 'tall', 'small', 'wide'], 3), ['123', '123', '444']);
	assert.deepEqual(draw(['small', 'tall', 'small', 'small', 'wide'], 4), ['1234', '1255']);
	assert.deepEqual(draw(['wide', 'tall', 'small'], 1), ['1', '2', '2', '3']);
	assert.deepEqual(draw([], 3), []);
});

// @covers design-system: A tile grid has no holes
test('every arrangement of up to six tiles covers every cell once, in order, at least at its size', () => {
	const check = (sizes) => {
		for (let columns = 1; columns <= 5; columns += 1) {
			for (const row of draw(sizes, columns)) assert.ok(!row.includes('.'), `${sizes} in ${columns}: a hole`);
			const places = placeTiles(sizes, columns);
			places.forEach((place, index) => {
				assert.ok(place.rows >= (sizes[index] === 'tall' ? 2 : 1));
				assert.ok(place.columns >= (sizes[index] === 'wide' ? Math.min(2, columns) : 1));
				const before = places[index - 1];
				if (before)
					assert.ok(
						place.row > before.row || (place.row === before.row && place.column > before.column),
						`${sizes} in ${columns}: out of order`,
					);
			});
		}
		if (sizes.length < 6) for (const size of SIZES) check([...sizes, size]);
	};
	check([]);
});
