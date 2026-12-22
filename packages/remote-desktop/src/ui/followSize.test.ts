import assert from 'node:assert/strict';
import test from 'node:test';
import { followElementSize } from './followSize.ts';

/** An element whose size the test sets, and a viewer that records each time
 * it is told to ask the desktop for that size. */
function following(width: number, height: number) {
	const size = { width, height };
	const asked: string[] = [];
	let measure = () => {};
	let observed = true;
	const rfb = {
		on: false,
		get resizeSession() {
			return this.on;
		},
		set resizeSession(next: boolean) {
			this.on = next;
			if (next) asked.push(`${size.width}x${size.height}`);
		},
	};
	const follower = followElementSize(
		{ getBoundingClientRect: () => ({ ...size }) },
		(run) => {
			measure = run;
			return () => {
				observed = false;
			};
		},
	);
	const become = (nextWidth: number, nextHeight: number) => {
		size.width = nextWidth;
		size.height = nextHeight;
		measure();
	};
	return { follower, rfb, asked, become, observed: () => observed };
}

// @covers server-desktop: A size too small to show leaves the desktop's size
test('a tab that collapses stops asking, and asks for its new size when it returns', () => {
	const { follower, rfb, asked, become } = following(1139, 900);
	follower.attach(rfb, true);
	assert.deepEqual(asked, ['1139x900']);
	for (const [width, height] of [
		[0, 0],
		[20, 700],
		[700, 31],
	] as const) {
		become(width, height);
		assert.equal(rfb.resizeSession, false, `${width}x${height}`);
	}
	become(450, 900);
	assert.equal(rfb.resizeSession, true);
	assert.deepEqual(asked, ['1139x900', '450x900']);
	become(32, 32);
	assert.equal(rfb.resizeSession, true, 'the smallest size is still followed');
});

// @covers server-desktop: A size too small to show leaves the desktop's size
test('a tab that opens hidden asks once it has a size', () => {
	const { follower, rfb, asked, become } = following(0, 0);
	follower.attach(rfb, true);
	assert.deepEqual(asked, []);
	become(800, 600);
	assert.deepEqual(asked, ['800x600']);
});

test('a viewer that should not follow its size never asks, whatever its size', () => {
	const { follower, rfb, asked, become } = following(800, 600);
	follower.attach(rfb, false);
	become(0, 0);
	become(900, 700);
	assert.deepEqual(asked, []);
	follower.want(true);
	assert.deepEqual(asked, ['900x700']);
	follower.want(false);
	assert.equal(rfb.resizeSession, false);
});

test('once stopped it is not observed and drives nothing', () => {
	const { follower, rfb, become, observed } = following(800, 600);
	follower.attach(rfb, true);
	follower.stop();
	assert.equal(observed(), false);
	become(0, 0);
	assert.equal(rfb.resizeSession, true);
});

// @covers server-desktop: A size too small to show leaves the desktop's size
test('an ask of noVNC’s own after the tab hides, before the observer runs, asks for nothing', () => {
	const size = { width: 1000, height: 644 };
	const asked: string[] = [];
	const rfb = {
		on: false,
		get resizeSession() {
			return this.on;
		},
		set resizeSession(next: boolean) {
			this.on = next;
			if (next) this._requestRemoteResize();
		},
		// As noVNC does on the reply to its last ask, or after its rate limit.
		_requestRemoteResize() {
			if (this.on) asked.push(`${size.width}x${size.height}`);
		},
	};
	let measure = () => {};
	const follower = followElementSize(
		{ getBoundingClientRect: () => ({ ...size }) },
		(run) => {
			measure = run;
			return () => undefined;
		},
	);
	follower.attach(rfb, true);
	assert.deepEqual(asked, ['1000x644']);
	// Hidden; the observer has not been told yet.
	size.width = 0;
	size.height = 0;
	rfb._requestRemoteResize();
	assert.deepEqual(asked, ['1000x644']);
	assert.equal(rfb.resizeSession, false);
	size.width = 900;
	size.height = 594;
	measure();
	assert.deepEqual(asked, ['1000x644', '900x594']);
});
