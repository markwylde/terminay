/**
 * Keeps Home's tab rows from scrolling (homeTabStripFit.ts).
 *
 * Dockview lays a group's tabs out in a list that would scroll once they are
 * wider than the row. Home's CSS takes the scroller away; this measures each
 * row whenever its tabs change size, number, order or which is in front, and
 * marks every tab the row cannot show whole with
 * `data-terminay-home-tab-overflowed`, which Home's CSS leaves undrawn. The tab
 * keeps its box, so Dockview's own overflow test — a tab's box against the
 * list's — puts exactly those tabs in the row's overflow menu.
 *
 * Something can still scroll a list that does not scroll on its own (Dockview
 * calls `scrollIntoView` when a tab is chosen from the menu), so every
 * measurement first puts the list back at its start, and a tab in front that
 * does not fit is moved into the row instead.
 */

import type { DockviewApi } from 'dockview-react';
import { fitHomeTabStrip } from './homeTabStripFit.ts';

export const HOME_TAB_OVERFLOWED_ATTRIBUTE =
	'data-terminay-home-tab-overflowed';

const TAB_LIST = '.dv-tabs-container';

function tabsOf(list: HTMLElement): HTMLElement[] {
	return [...list.children].filter(
		(child): child is HTMLElement =>
			child instanceof HTMLElement && child.classList.contains('dv-tab'),
	);
}

function panelOf(tab: HTMLElement | undefined, api: DockviewApi) {
	const id = tab
		?.querySelector('[data-terminay-home-tab]')
		?.getAttribute('data-terminay-home-tab');
	return id == null ? undefined : api.getPanel(id);
}

function fitRow(list: HTMLElement, api: DockviewApi): void {
	if (list.scrollLeft !== 0) list.scrollLeft = 0;
	const tabs = tabsOf(list);
	const box = list.getBoundingClientRect();
	// A row that is not laid out (Home hidden, a collapsed group) has nothing
	// to measure; leave it as it is until it is.
	if (box.width === 0) return;
	const activeIndex = tabs.findIndex((tab) =>
		tab.classList.contains('dv-active-tab'),
	);
	const fit = fitHomeTabStrip(
		box,
		tabs.map((tab) => tab.getBoundingClientRect()),
		activeIndex,
	);
	let changed = false;
	tabs.forEach((tab, index) => {
		const overflowed = fit.shown[index] === false;
		if (tab.hasAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE) === overflowed) return;
		tab.toggleAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE, overflowed);
		changed = true;
	});
	// Dockview rebuilds its menu when the row resizes or its tabs come and go,
	// not when one tab grows (a longer title) and pushes another out.
	if (changed) panelOf(tabs[0], api)?.group.model.header.refreshOverflow();
	// Keep the row's one keyboard stop on a tab it shows.
	const stop = tabs.find((tab) => tab.tabIndex === 0);
	if (stop === undefined || stop.hasAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE)) {
		const shownStop =
			tabs[activeIndex] !== undefined &&
			!tabs[activeIndex].hasAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE)
				? tabs[activeIndex]
				: tabs.find((tab) => !tab.hasAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE));
		if (shownStop !== undefined)
			for (const tab of tabs) tab.tabIndex = tab === shownStop ? 0 : -1;
	}
	if (fit.moveActiveTo === undefined) return;
	const panel = panelOf(tabs[activeIndex], api);
	if (panel === undefined) return;
	// Dockview moves a panel by taking it out of its group and putting it
	// back, which makes its group the active one and can drop focus from what
	// the person is typing in. Both are put back as they were.
	const activeBefore = api.activePanel;
	const focused = document.activeElement;
	panel.api.moveTo({ group: panel.group, index: fit.moveActiveTo });
	if (activeBefore !== undefined && activeBefore !== panel)
		activeBefore.api.setActive();
	// Dockview puts the panel's content back a frame later, too.
	const refocus = () => {
		if (
			focused instanceof HTMLElement &&
			focused !== document.body &&
			focused.isConnected &&
			document.activeElement !== focused
		)
			focused.focus({ preventScroll: true });
	};
	refocus();
	window.requestAnimationFrame(refocus);
}

/**
 * Arrow keys, Home and End move focus along a row's tabs. Dockview's own
 * handling counts the tabs the row leaves undrawn, and would put focus on one
 * that cannot take it; this walks only the tabs the row shows.
 */
function onTabKey(event: KeyboardEvent): void {
	const target = event.target;
	if (!(target instanceof HTMLElement) || !target.classList.contains('dv-tab'))
		return;
	const list = target.parentElement;
	if (list === null || !list.matches(TAB_LIST)) return;
	const tabs = tabsOf(list);
	const shown = tabs.filter(
		(tab) => !tab.hasAttribute(HOME_TAB_OVERFLOWED_ATTRIBUTE),
	);
	const index = shown.indexOf(target);
	if (index === -1 || shown.length === 0) return;
	const next =
		event.key === 'ArrowRight'
			? shown[Math.min(index + 1, shown.length - 1)]
			: event.key === 'ArrowLeft'
				? shown[Math.max(index - 1, 0)]
				: event.key === 'Home'
					? shown[0]
					: event.key === 'End'
						? shown[shown.length - 1]
						: undefined;
	if (next === undefined) return;
	event.preventDefault();
	event.stopPropagation();
	for (const tab of tabs) tab.tabIndex = tab === next ? 0 : -1;
	next.focus();
}

/**
 * Dockview turns a wheel over the tab row into scrolling it, even where the
 * row cannot scroll on its own; the wheel stops at Home instead.
 */
function onWheel(event: WheelEvent): void {
	if (
		event.target instanceof Element &&
		event.target.closest('.dv-tabs-and-actions-container') !== null
	)
		event.stopPropagation();
}

/** Watches every tab row under `root`. Returns what stops watching. */
export function watchHomeTabRows(
	root: HTMLElement,
	api: DockviewApi,
): () => void {
	let frame: number | undefined;
	const fitAll = () => {
		frame = undefined;
		for (const list of root.querySelectorAll<HTMLElement>(TAB_LIST)) {
			observe(list);
			fitRow(list, api);
		}
	};
	const schedule = () => {
		if (frame === undefined) frame = window.requestAnimationFrame(fitAll);
	};

	// A row's or a tab's size: the window, the sidebar, a split, a title.
	const resizes = new ResizeObserver(schedule);
	// Tabs added to, removed from or reordered in a row.
	const changes = new MutationObserver(schedule);
	const observed = new WeakSet<Element>();
	function observe(list: HTMLElement): void {
		if (!observed.has(list)) {
			observed.add(list);
			resizes.observe(list);
			changes.observe(list, { childList: true });
		}
		for (const tab of tabsOf(list)) {
			if (observed.has(tab)) continue;
			observed.add(tab);
			resizes.observe(tab);
		}
	}
	// Groups come and go as tabs are split and joined, and which tab is in
	// front changes without any row changing size.
	const events = [
		api.onDidAddGroup(schedule),
		api.onDidRemoveGroup(schedule),
		api.onDidAddPanel(schedule),
		api.onDidRemovePanel(schedule),
		api.onDidMovePanel(schedule),
		api.onDidActivePanelChange(schedule),
		api.onDidLayoutChange(schedule),
	];
	// Scroll does not bubble; listen on the way down for the rows' own. The
	// row goes back to its start here, before Dockview's own listener reads
	// where it is: Dockview remembers that offset and puts the row back there
	// on its next frame, so a reset any later would be undone.
	const onScroll = (event: Event) => {
		const target = event.target;
		if (!(target instanceof HTMLElement) || !target.matches(TAB_LIST)) return;
		if (target.scrollLeft !== 0) target.scrollLeft = 0;
		schedule();
	};
	root.addEventListener('scroll', onScroll, true);
	root.addEventListener('keydown', onTabKey, true);
	root.addEventListener('wheel', onWheel, true);
	schedule();

	return () => {
		if (frame !== undefined) window.cancelAnimationFrame(frame);
		resizes.disconnect();
		changes.disconnect();
		for (const event of events) event.dispose();
		root.removeEventListener('scroll', onScroll, true);
		root.removeEventListener('keydown', onTabKey, true);
		root.removeEventListener('wheel', onWheel, true);
	};
}
