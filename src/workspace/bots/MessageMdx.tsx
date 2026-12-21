/**
 * A bot message's MDX, under its text (bot-live-messages, ADR-0229). It is
 * untrusted code: it runs only in the app-view sandbox, with no network and
 * no way to act, and none of it is given to this page.
 */

import { BOT_MESSAGE_MDX_HEIGHT, type BotMessageMdx } from '@terminay/protocol';
import { type RefObject, useEffect, useRef, useState } from 'react';
import {
	APP_VIEW_SANDBOX,
	appViewAvailable,
	appViewProxyUrl,
} from '../appWindows/appViewAvailability';
import { buildViewDocument, inertJsonLiteral } from '../appWindows/viewDocument';
import { useBotViewFrame } from './useBotViewFrame';

/** The height held for content that has never been measured. */
const FIRST_HEIGHT = 20;
const REMEMBERED = 500;
/** A failed read is tried again after this long, then twice as long each time. */
const RETRY_MS = 1_000;
const RETRY_MOST_MS = 30_000;

/**
 * What is known of content that is not running: how tall a message's content
 * last was, by message, and whether it left, by message and revision. An edit
 * starts at the height it replaces, so Chat does not move under the reader.
 */
const remembered = new Map<string, { height?: number; gone?: boolean }>();
function remember(key: string, fact: { height?: number; gone?: boolean }): void {
	const known = { ...remembered.get(key), ...fact };
	remembered.delete(key);
	remembered.set(key, known);
	if (remembered.size > REMEMBERED)
		remembered.delete(remembered.keys().next().value as string);
}

export function MessageMdx({
	messageId,
	mdxRevision,
	load,
}: Readonly<{
	messageId: string;
	mdxRevision: number;
	load: (messageId: string) => Promise<BotMessageMdx>;
}>) {
	const holder = useRef<HTMLDivElement>(null);
	const near = useNearView(holder);
	const [available, setAvailable] = useState<boolean>();
	const [page, setPage] = useState<{ revision: number; html: string }>();
	/** Reads of the wanted revision that failed in a row. */
	const [failures, setFailures] = useState(0);
	// Re-read from `remembered`, which outlives this component.
	const [, setGone] = useState<string>();

	useEffect(() => {
		let live = true;
		void appViewAvailable().then((value) => {
			if (live) setAvailable(value);
		});
		return () => {
			live = false;
		};
	}, []);

	// An edit of only the text keeps the revision, and so the running page. Until
	// a new page has been read, the old one stays.
	const wanted =
		near &&
		available === true &&
		(page?.revision ?? 0) < mdxRevision &&
		!remembered.get(`${messageId}:${mdxRevision}`)?.gone;
	// What was replaced while it was out of view does not run again.
	const stale = !near && page !== undefined && page.revision < mdxRevision;
	useEffect(() => {
		if (stale) setPage(undefined);
	}, [stale]);
	useEffect(() => {
		if (!wanted) return;
		let live = true;
		const read = () =>
			Promise.all([load(messageId), pageAround()])
				.then(([mdx, around]) => {
					if (!live) return;
					setFailures(0);
					setPage({
						revision: Math.max(mdxRevision, mdx.mdxRevision),
						html: around(mdx.code),
					});
				})
				.catch(() => {
					if (live) setFailures(failures + 1);
				});
		const timer = setTimeout(
			() => void read(),
			failures === 0 ? 0 : Math.min(RETRY_MS * 2 ** (failures - 1), RETRY_MOST_MS),
		);
		return () => {
			live = false;
			clearTimeout(timer);
		};
	}, [wanted, load, messageId, mdxRevision, failures]);

	const key = `${messageId}:${page?.revision ?? mdxRevision}`;
	const gone = remembered.get(key)?.gone;
	const height = remembered.get(messageId)?.height;
	const note =
		available === false
			? 'This content needs a sandboxed frame, which this host cannot run.'
			: gone
				? 'This content closed itself because it tried to leave.'
				: failures > 0 && page === undefined
					? 'This content could not be loaded. Trying again…'
					: undefined;
	return (
		<div
			ref={holder}
			className="bots-mdx"
			data-terminay-message-mdx={mdxRevision}
			data-terminay-message-mdx-state={
				note !== undefined ? 'note' : near && page ? 'running' : 'waiting'
			}
		>
			{note !== undefined ? (
				<p className="bots-faint" role="status">
					{note}
				</p>
			) : near && page !== undefined ? (
				<MdxFrame
					key={key}
					html={page.html}
					height={height}
					onHeight={(next) => remember(messageId, { height: next })}
					onGone={() => {
						remember(key, { gone: true });
						setGone(key);
						setPage(undefined);
					}}
				/>
			) : (
				<div style={{ height: `${height ?? FIRST_HEIGHT}px` }} />
			)}
		</div>
	);
}

function MdxFrame({
	html,
	height: before,
	onHeight,
	onGone,
}: Readonly<{
	html: string;
	height: number | undefined;
	onHeight: (height: number) => void;
	onGone: () => void;
}>) {
	const [height, setHeight] = useState<number>();
	const { frameRef } = useBotViewFrame(html, {
		onHeight: (reported) => {
			const next = Math.min(reported, BOT_MESSAGE_MDX_HEIGHT);
			setHeight(next);
			onHeight(next);
		},
		onGone,
	});
	return (
		<iframe
			ref={frameRef}
			className="bots-mdx__frame"
			title="Message content"
			src={appViewProxyUrl()}
			sandbox={APP_VIEW_SANDBOX}
			referrerPolicy="no-referrer"
			data-sized={height !== undefined}
			style={{ height: `${height ?? before ?? FIRST_HEIGHT}px` }}
		/>
	);
}

/** The document a message's code runs in. React and the fonts load with the first one. */
async function pageAround(): Promise<(code: string) => string> {
	const [{ MESSAGE_MDX_GUEST_SCRIPT }, { BOT_VIEW_FONTS }] = await Promise.all([
		import('./mdx/guest.generated'),
		import('./botViewFonts'),
	]);
	return (code) =>
		buildViewDocument({
			html:
				'<!doctype html><div id="terminay-mdx"></div>' +
				`<script>${MESSAGE_MDX_GUEST_SCRIPT}</script>` +
				`<script>terminayShow(${inertJsonLiteral(code)})</script>`,
			source: { kind: 'message' },
			fonts: BOT_VIEW_FONTS,
		}).html;
}

/**
 * Whether an element is near the visible part of its scroller: true from about
 * a screen away, and false again only several screens away. While it is not
 * laid out, as in a hidden tab, nothing changes.
 */
function useNearView(target: RefObject<HTMLElement | null>): boolean {
	const [near, setNear] = useState(false);
	useEffect(() => {
		const element = target.current;
		if (element === null) return;
		if (typeof IntersectionObserver === 'undefined') {
			setNear(true);
			return;
		}
		let root = element.parentElement;
		while (root && !/auto|scroll/u.test(getComputedStyle(root).overflowY))
			root = root.parentElement;
		const watch = (margin: string, seen: boolean) => {
			const observer = new IntersectionObserver(
				(entries) => {
					const entry = entries.at(-1);
					if (entry?.isIntersecting === seen && entry.boundingClientRect.width > 0)
						setNear(seen);
				},
				{ root, rootMargin: `${margin} 0px` },
			);
			observer.observe(element);
			return observer;
		};
		const observers = [watch('100%', true), watch('400%', false)];
		return () => {
			for (const observer of observers) observer.disconnect();
		};
	}, [target]);
	return near;
}
