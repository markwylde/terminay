import assert from 'node:assert/strict';
import test from 'node:test';
import { countColumns, placeTiles } from '../dist/tiles.js';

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
	assert.deepEqual(draw(['small', 'small'], 3), ['122']);
	assert.deepEqual(draw([], 3), []);
	for (const columns of [0, -1, Number.NaN]) assert.deepEqual(placeTiles(['wide'], columns), placeTiles(['wide'], 1));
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

// @covers design-system: A tile grid has no holes
test('the column count settles when a scrollbar comes and goes with a column', () => {
	assert.equal(countColumns(804, 12), 3);
	assert.equal(countColumns(803, 12), 2);
	assert.equal(countColumns(100, 12), 1);
	for (const scrollbar of [8, 15, 17]) {
		for (let width = 780; width <= 860; width += 1) {
			// Three columns overflow the page and show the scrollbar; two do not.
			const measured = (columns) => (columns >= 3 ? width - scrollbar : width);
			let columns = countColumns(width, 12);
			for (let pass = 0; pass < 4; pass += 1) columns = countColumns(measured(columns), 12, columns);
			assert.equal(countColumns(measured(columns), 12, columns), columns, `${width}px with a ${scrollbar}px scrollbar`);
		}
	}
	// A pane that really grows gains its column.
	assert.equal(countColumns(824, 12, 2), 3);
});
