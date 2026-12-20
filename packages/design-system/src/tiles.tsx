import { type CSSProperties, type ReactNode, useCallback, useRef, useState } from 'react';

/** One cell, two columns, or two rows. */
export type TileSize = 'small' | 'wide' | 'tall';

/** The narrowest a column of tiles may be. */
const COLUMN = 260;
/** As wide as any scrollbar that takes room from the page. */
const SCROLLBAR = 20;

/** Where a tile is drawn: its first cell, counted from 0, and how many it covers. */
export type TilePlace = { row: number; column: number; rows: number; columns: number };

/**
 * Places tiles in the order given, left to right and top to bottom, so that
 * every cell of every row is covered by exactly one of them. A size is the
 * least a tile takes: it grows into cells the next tile could not use.
 */
export function placeTiles(sizes: readonly TileSize[], count: number): TilePlace[] {
	const columns = Math.max(1, Math.floor(count) || 1);
	const places: TilePlace[] = [];
	/** The tile in each cell, by row. */
	const cells: (TilePlace | undefined)[][] = [];
	const rowAt = (row: number) => {
		cells[row] ??= Array.from({ length: columns });
		return cells[row];
	};
	const cover = (place: TilePlace) => {
		for (let row = place.row; row < place.row + place.rows; row += 1)
			rowAt(row).fill(place, place.column, place.column + place.columns);
	};

	/** Gives a row's empty cells from `column` up to `end` to a neighbour. */
	const fill = (row: number, column: number, end: number) => {
		const before = column > 0 ? rowAt(row)[column - 1] : undefined;
		if (before?.row === row) {
			before.columns += end - column;
			cover(before);
			return;
		}
		// The run is beside a tall tile from the row above, or starts the row under
		// one. Only tall tiles reach into this row and the run stops at them, so
		// the tiles above it end where it does.
		for (const above of new Set(rowAt(row - 1).slice(column, end))) {
			if (!above) continue;
			above.rows += 1;
			cover(above);
		}
	};
	const fillRow = (row: number, from: number, to: number) => {
		let column = from;
		while (column < to) {
			if (rowAt(row)[column]) {
				column += 1;
				continue;
			}
			let end = column;
			while (end < to && !rowAt(row)[end]) end += 1;
			fill(row, column, end);
			column = end;
		}
	};

	let row = 0;
	let column = 0;
	for (const size of sizes) {
		const wanted = { rows: size === 'tall' ? 2 : 1, columns: size === 'wide' ? Math.min(2, columns) : 1 };
		const fits = () =>
			column + wanted.columns <= columns &&
			rowAt(row)
				.slice(column, column + wanted.columns)
				.every((cell) => !cell);
		while (!fits()) {
			column += 1;
			if (column < columns) continue;
			fillRow(row, 0, columns);
			row += 1;
			column = 0;
		}
		// Cells skipped on the row it lands on are before it, so fill them first.
		fillRow(row, 0, column);
		const place = { row, column, ...wanted };
		cover(place);
		places.push(place);
		column += wanted.columns;
	}
	for (let last = 0; last < cells.length; last += 1) fillRow(last, 0, columns);
	return places;
}

/**
 * How many columns `width` holds, when `shown` are drawn now. Fewer columns can
 * make the page short enough to lose its scrollbar, whose room would then bring
 * the column back, and so on for ever. So one is added only with room to spare.
 */
export function countColumns(width: number, gap: number, shown?: number): number {
	const fit = (room: number) => Math.max(1, Math.floor((room + gap) / (COLUMN + gap)) || 1);
	const count = fit(width);
	return shown !== undefined && count > shown ? Math.max(shown, fit(width - SCROLLBAR)) : count;
}

function columnsIn(grid: HTMLElement, shown?: number): number {
	const style = getComputedStyle(grid);
	const pixels = (length: string) => Number.parseFloat(length) || 0;
	const width = grid.clientWidth - pixels(style.paddingLeft) - pixels(style.paddingRight);
	return countColumns(width, pixels(style.columnGap), shown);
}

export type TileGridProps = {
	/** Each tile's size, in order. */
	sizes: readonly TileSize[];
	/** Draws the tiles. Put each style on its tile, which is the grid's own child. */
	children: (styles: CSSProperties[]) => ReactNode;
	className?: string;
};

/**
 * Tiles in order with no holes between them (rule 23). A tile is drawn larger
 * than its size where the next one leaves cells unused.
 */
export function TileGrid({ sizes, children, className }: TileGridProps) {
	const [columns, setColumns] = useState(1);
	const observer = useRef<ResizeObserver | null>(null);
	const ref = useCallback((element: HTMLElement | null) => {
		observer.current?.disconnect();
		observer.current = null;
		if (!element) return;
		let shown: number | undefined;
		const measure = () => {
			// A page behind another has no width. It keeps the columns it had.
			if (element.clientWidth === 0) return;
			shown = columnsIn(element, shown);
			setColumns(shown);
		};
		measure();
		observer.current = new ResizeObserver(measure);
		observer.current.observe(element);
	}, []);
	const styles = placeTiles(sizes, columns).map((place) => ({
		gridRow: `${place.row + 1} / span ${place.rows}`,
		gridColumn: `${place.column + 1} / span ${place.columns}`,
	}));
	return (
		<div
			ref={ref}
			className={className ? `tds-tiles ${className}` : 'tds-tiles'}
			style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
		>
			{children(styles)}
		</div>
	);
}

/** A tile's buttons. They share their lines, so none is left alone under a full one. */
export function TileActions({ children }: { children: ReactNode }) {
	return <div className="tds-tile-actions">{children}</div>;
}
