import assert from 'node:assert/strict';
import test from 'node:test';
import { type LayoutReport, normalizeLayoutReport } from '@terminay/protocol';
import {
	type ManagerLayoutMessage,
	readManagerLayoutHost,
	startLayoutReporter,
} from './layoutReporter.ts';
import { diagnosticsEnabledIn, withDiagnostics } from './serverDiagnosticsState.ts';

class Target extends EventTarget {
	listeners = 0;
	override addEventListener(...args: Parameters<EventTarget['addEventListener']>) {
		this.listeners += 1;
		super.addEventListener(...args);
	}
	override removeEventListener(...args: Parameters<EventTarget['removeEventListener']>) {
		this.listeners -= 1;
		super.removeEventListener(...args);
	}
}

function page() {
	const frames: Array<() => void> = [];
	const viewport = Object.assign(new Target(), {
		width: 402, height: 812, offsetTop: 62, offsetLeft: 0, pageTop: 62, scale: 1,
	});
	const document = Object.assign(new Target(), {
		visibilityState: 'visible',
		activeElement: null as null | { matches: () => boolean },
		documentElement: { clientHeight: 874, scrollHeight: 874 },
		querySelector: () => ({ getBoundingClientRect: () => ({ top: 0, height: 40 }) }),
	});
	const window = Object.assign(new Target(), {
		document, visualViewport: viewport, innerWidth: 402, innerHeight: 874, scrollY: 0,
		screen: { height: 874 },
		parent: {},
		getComputedStyle: () => ({ getPropertyValue: () => '62px' }),
		matchMedia: () => ({ matches: true }),
		requestAnimationFrame: (run: () => void) => frames.push(run),
		cancelAnimationFrame: () => void frames.splice(0),
	});
	const tap = (matching: string) => {
		const event = new Event('pointerdown');
		Object.defineProperty(event, 'target', {
			value: { closest: (selector: string) => (selector.includes(matching) ? {} : null) },
		});
		document.dispatchEvent(Object.assign(event, { clientX: 330, clientY: 632, screenY: 632 }));
	};
	return {
		document, tap, viewport,
		window: window as unknown as Window,
		listeners: () => window.listeners + document.listeners + viewport.listeners,
		paint: () => {
			for (const run of frames.splice(0)) run();
		},
	};
}

// @covers server-diagnostics: Clients report layout only while diagnostics are on
test('starting says how the page is now, before anything moves', () => {
	const view = page();
	const sent: LayoutReport[] = [];
	const stop = startLayoutReporter({ window: view.window, send: (report) => sent.push(report) });
	assert.equal(sent.length, 1);
	assert.equal(sent[0]?.reason, 'start');
	assert.equal(sent[0]?.session?.viewportTop, 62);
	assert.equal(sent[0]?.session?.headerTop, 0);
	assert.equal(sent[0]?.standalone, true);
	// Everything sent survives the server's closed shape unchanged.
	assert.deepEqual(normalizeLayoutReport(sent[0]), sent[0]);
	stop();
});

// @covers server-diagnostics: Clients report layout only while diagnostics are on
test('changes within one frame are one report, and stopping removes every listener', () => {
	const view = page();
	const sent: LayoutReport[] = [];
	assert.equal(view.listeners(), 0);
	const stop = startLayoutReporter({ window: view.window, send: (report) => sent.push(report) });
	assert.ok(view.listeners() > 0);
	view.viewport.dispatchEvent(new Event('resize'));
	view.viewport.dispatchEvent(new Event('scroll'));
	view.paint();
	assert.deepEqual(sent.map((report) => report.reason), ['start', 'viewport']);
	view.viewport.dispatchEvent(new Event('resize'));
	stop();
	view.paint();
	view.tap('[role="tab"]');
	assert.equal(sent.length, 2);
	assert.equal(view.listeners(), 0);
});

// @covers server-diagnostics: Clients report layout only while diagnostics are on
test('a tap is reported even while the terminal has focus, but not one that could give away typing', () => {
	const view = page();
	const sent: LayoutReport[] = [];
	view.document.activeElement = { matches: () => true };
	const stop = startLayoutReporter({ window: view.window, send: (report) => sent.push(report) });
	for (const place of ['textarea', '.terminal-mobile-keyboard-accessory', 'server-desktop']) view.tap(place);
	assert.equal(sent.length, 1);
	view.tap('[role="tab"]');
	assert.deepEqual(sent[1]?.tap, { clientX: 330, clientY: 632, screenY: 632, onControl: true });
	assert.equal(sent[1]?.editing, true);
	stop();
});

// @covers server-diagnostics: Clients report layout only while diagnostics are on
test('the manager is asked only while reporting, and its geometry is passed on', () => {
	const view = page();
	const sent: LayoutReport[] = [];
	const asked: boolean[] = [];
	let tell: (message: ManagerLayoutMessage) => void = () => undefined;
	const layoutDiagnostics = {
		request: (enabled: boolean) => void asked.push(enabled),
		subscribe: (listener: typeof tell) => {
			tell = listener;
			return () => undefined;
		},
	};
	const manager = readManagerLayoutHost({ __TERMINAY_SESSION_TRANSPORT__: { layoutDiagnostics } });
	assert.ok(manager);
	assert.equal(readManagerLayoutHost({ __TERMINAY_SESSION_TRANSPORT__: { layoutDiagnostics: {} } }), undefined);
	const stop = startLayoutReporter({ window: view.window, send: (report) => sent.push(report), manager });
	tell({ tapped: true, layout: { frameTop: 124 }, tap: { clientX: 1, clientY: 2, insideFrame: true } });
	assert.deepEqual(sent.at(-1), {
		reason: 'manager-tap',
		manager: { frameTop: 124 },
		tap: { clientX: 1, clientY: 2, insideFrame: true },
	});
	stop();
	assert.deepEqual(asked, [true, false]);
});

test('a server counts as on only when its settings say so', () => {
	assert.equal(diagnosticsEnabledIn({ settings: { diagnostics: { enabled: true } } }), true);
	for (const state of [null, {}, { settings: null }, { settings: { diagnostics: { enabled: 'true' } } }])
		assert.equal(diagnosticsEnabledIn(state), false);
	const one = withDiagnostics(new Set(), 'a', true);
	assert.equal(withDiagnostics(one, 'a', true), one);
	assert.deepEqual([...withDiagnostics(withDiagnostics(one, 'b', true), 'a', false)], ['b']);
});
