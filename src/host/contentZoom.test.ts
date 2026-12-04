import assert from 'node:assert/strict';
import test from 'node:test';
import {
	CONTENT_ZOOM_PROPERTY,
	getContentZoomLevel,
	startContentZoom,
	subscribeContentZoom,
} from './contentZoom.ts';

function fakes() {
	let emit: (level: number) => void = () => {};
	let unsubscribed = 0;
	const written: Array<[string, string]> = [];
	const source = (listener: (level: number) => void) => {
		emit = listener;
		return () => {
			unsubscribed++;
		};
	};
	const target = {
		style: {
			setProperty(name: string, value: string) {
				written.push([name, value]);
			},
			removeProperty(name: string) {
				written.push([name, '<removed>']);
			},
		},
	};
	return {
		source,
		target,
		written,
		emit: (n: number) => emit(n),
		unsubscribed: () => unsubscribed,
	};
}

test('publishes the terminal zoom step as a root scale', () => {
	const f = fakes();
	const stop = startContentZoom(f.source, f.target);
	f.emit(3);
	assert.equal(getContentZoomLevel(), 3);
	assert.deepEqual(f.written.at(-1), [CONTENT_ZOOM_PROPERTY, String(16 / 13)]);
	f.emit(0);
	assert.deepEqual(f.written.at(-1), [CONTENT_ZOOM_PROPERTY, '1']);
	f.emit(-2);
	assert.deepEqual(f.written.at(-1), [CONTENT_ZOOM_PROPERTY, String(11 / 13)]);
	stop();
});

test('an invalid level publishes the unzoomed scale', () => {
	const f = fakes();
	const stop = startContentZoom(f.source, f.target);
	f.emit(Number.NaN);
	assert.equal(getContentZoomLevel(), 0);
	assert.deepEqual(f.written.at(-1), [CONTENT_ZOOM_PROPERTY, '1']);
	stop();
});

test('starting twice subscribes once, and stop unsubscribes', () => {
	const f = fakes();
	const stop = startContentZoom(f.source, f.target);
	const g = fakes();
	assert.equal(startContentZoom(g.source, g.target), stop);
	stop();
	assert.equal(f.unsubscribed(), 1);
	assert.equal(g.unsubscribed(), 0);
	// A later start subscribes again.
	const again = startContentZoom(g.source, g.target);
	g.emit(1);
	assert.deepEqual(g.written.at(-1), [CONTENT_ZOOM_PROPERTY, String(14 / 13)]);
	again();
});

test('listeners hear a change only after the scale is written', () => {
	const f = fakes();
	const stop = startContentZoom(f.source, f.target);
	const seen: string[] = [];
	const off = subscribeContentZoom(() => {
		seen.push(f.written.at(-1)?.[1] ?? '');
	});
	f.emit(2);
	assert.deepEqual(seen, [String(15 / 13)]);
	off();
	f.emit(4);
	assert.equal(seen.length, 1);
	stop();
});

test('stopping returns to the design size and tells listeners', () => {
	const f = fakes();
	const stop = startContentZoom(f.source, f.target);
	f.emit(3);
	let heard = 0;
	const off = subscribeContentZoom(() => {
		heard++;
	});
	stop();
	assert.equal(getContentZoomLevel(), 0);
	assert.deepEqual(f.written.at(-1), [CONTENT_ZOOM_PROPERTY, '<removed>']);
	assert.equal(heard, 1);
	off();
});
