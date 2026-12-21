/**
 * A bot's banner under its chat header (bot-banner, ADR-0180): a one-line
 * strip with the collapse toggle, and under it the bot's page, running in the
 * app-view sandbox with no network. Only the bot can remove it.
 */

import type { BotMessagesClient } from '@terminay/client-core';
import { Button, formatAgo, formatFull, usePageWide } from '@terminay/design-system';
import {
	BOT_BANNER_NARROW_WIDTH,
	type BotBanner as BotBannerRecord,
	botBannerCap,
} from '@terminay/protocol';
import { ChevronDown, ChevronUp } from 'lucide-react';
import {
	type ReactNode,
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import {
	APP_VIEW_SANDBOX,
	appViewAvailable,
	appViewProxyUrl,
} from '../appWindows/appViewAvailability';
import { buildViewDocument } from '../appWindows/viewDocument';
import type { BannerActionValues } from './bannerViewBridge';
import {
	BannerFitReporter,
	bannerFrameHeight,
	recallBannerCollapsed,
	rememberBannerCollapsed,
} from './botBannerModel';
import { type SummaryPart, summaryParts, summaryText } from './botBannerSummary';
import { BOT_VIEW_FONTS } from './botViewFonts';
import { useBotBanner } from './useBotBanner';
import { useBotViewFrame } from './useBotViewFrame';
import { useNow } from './useNow';
import { refusalText, type ServerBots } from './useServerBots';

export const BOT_BANNER_UNAVAILABLE_NOTE =
	'The banner needs a sandboxed frame, which this host cannot run.';
export const BOT_BANNER_GONE_NOTE =
	'The banner closed itself because its page tried to leave.';

export function BotBanner({
	server,
	botId,
}: Readonly<{
	server: Pick<ServerBots, 'serverId' | 'transport'>;
	botId: string;
}>) {
	const { client, state } = useBotBanner(server, botId);
	const banner = state?.banner ?? null;
	if (banner === null) return null;
	return (
		<BannerShown
			key={botId}
			client={client}
			serverId={server.serverId}
			banner={banner}
		/>
	);
}

function BannerShown({
	client,
	serverId,
	banner,
}: Readonly<{
	client: BotMessagesClient;
	serverId: string;
	banner: BotBannerRecord;
}>) {
	const botId = banner.botId;
	const [collapsed, setCollapsed] = useState(() =>
		recallBannerCollapsed(serverId, botId),
	);
	const [available, setAvailable] = useState<boolean>();
	// The page left; it stays gone until the bot changes the banner.
	const [goneAt, setGoneAt] = useState<number>();
	// Why the last action was refused, until the next action or banner change.
	const [refusal, setRefusal] = useState<string>();
	const rootRef = useRef<HTMLDivElement>(null);
	const [pageWidth, setPageWidth] = useState<number>();
	const wide = usePageWide();
	const now = useNow();

	useEffect(() => {
		let live = true;
		void appViewAvailable().then((value) => {
			if (live) setAvailable(value);
		});
		return () => {
			live = false;
		};
	}, []);

	// The page the bot tab is drawn on decides the cap, never the window.
	useEffect(() => {
		const root = rootRef.current;
		if (root === null) return;
		const page = root.closest<HTMLElement>('.tds-page') ?? root;
		const measure = () =>
			setPageWidth(page.getBoundingClientRect().width || undefined);
		measure();
		const View = root.ownerDocument.defaultView?.ResizeObserver;
		if (View === undefined) return;
		const observer = new View(measure);
		observer.observe(page);
		return () => observer.disconnect();
	}, []);
	const cap = botBannerCap(pageWidth ?? (wide ? BOT_BANNER_NARROW_WIDTH : 0));

	// Any change of the banner ends what the strip was saying about the last one.
	useEffect(() => {
		setRefusal(undefined);
	}, [banner.revision]);
	useEffect(() => {
		setGoneAt(undefined);
	}, [banner.revision]);

	const toggle = () => {
		const next = !collapsed;
		setCollapsed(next);
		rememberBannerCollapsed(serverId, botId, next);
	};

	const parts = useMemo(() => {
		try {
			return summaryParts(banner.summary);
		} catch {
			return [];
		}
	}, [banner.summary]);

	const gone = goneAt !== undefined;
	const showFrame = available === true && !collapsed && !gone;
	const note =
		available === false
			? BOT_BANNER_UNAVAILABLE_NOTE
			: gone && !collapsed
				? BOT_BANNER_GONE_NOTE
				: refusal;

	return (
		<div
			ref={rootRef}
			className="bots-banner"
			data-terminay-bot-banner={botId}
			data-terminay-bot-banner-state={
				available === false ? 'unavailable' : gone ? 'gone' : collapsed ? 'collapsed' : 'expanded'
			}
			data-terminay-bot-banner-revision={banner.revision}
			data-terminay-bot-banner-content-revision={banner.contentRevision}
		>
			<div className="bots-banner__strip">
				<span className="bots-banner__line">
					{collapsed || available === false ? (
						<BannerSummary parts={parts} />
					) : (
						<time
							className="bots-banner__updated"
							dateTime={new Date(banner.updatedAt).toISOString()}
							title={formatFull(banner.updatedAt)}
						>
							Updated {formatAgo(banner.updatedAt, { now })}
						</time>
					)}
				</span>
				{available === false ? null : (
					<Button
						kind="quiet"
						icon={collapsed ? ChevronDown : ChevronUp}
						aria-label={collapsed ? 'Expand banner' : 'Collapse banner'}
						aria-expanded={!collapsed}
						data-terminay-bot-banner-toggle="true"
						onClick={toggle}
					>
						{collapsed ? 'Expand' : 'Collapse'}
					</Button>
				)}
				{note === undefined ? null : (
					<p
						className="bots-banner__note"
						role={note === refusal ? 'alert' : 'status'}
						data-terminay-bot-banner-note={
							available === false ? 'unavailable' : note === refusal ? 'refused' : 'gone'
						}
					>
						{note}
					</p>
				)}
			</div>
			{showFrame ? (
				<BannerFrame
					key={banner.contentRevision}
					client={client}
					banner={banner}
					cap={cap}
					onGone={() => setGoneAt(banner.revision)}
					onRefused={setRefusal}
				/>
			) : null}
		</div>
	);
}

/** The summary on one line, from its parsed parts. */
export function BannerSummary({ parts }: Readonly<{ parts: readonly SummaryPart[] }>) {
	return (
		<span
			className="bots-banner__summary"
			data-terminay-bot-banner-summary="true"
			title={summaryText(parts)}
		>
			{summaryNodes(parts)}
		</span>
	);
}

function summaryNodes(parts: readonly SummaryPart[]): ReactNode[] {
	return parts.map((part, index) => {
		if (typeof part === 'string') return part;
		const children = summaryNodes(part.children);
		const key = `${index}:${part.tag}`;
		switch (part.tag) {
			case 'b':
				return <b key={key}>{children}</b>;
			case 'strong':
				return <strong key={key}>{children}</strong>;
			case 'i':
				return <i key={key}>{children}</i>;
			case 'em':
				return <em key={key}>{children}</em>;
			case 'code':
				return <code key={key}>{children}</code>;
			case 's':
				return <s key={key}>{children}</s>;
			case 'small':
				return <small key={key}>{children}</small>;
			case 'span':
				return (
					<span key={key} data-tone={part.tone}>
						{children}
					</span>
				);
			default:
				return null;
		}
	});
}

/** One content revision of the page, in one proxy frame. */
function BannerFrame({
	client,
	banner,
	cap,
	onGone,
	onRefused,
}: Readonly<{
	client: BotMessagesClient;
	banner: BotBannerRecord;
	cap: number;
	onGone: () => void;
	onRefused: (reason: string | undefined) => void;
}>) {
	const [reported, setReported] = useState<number>();
	// What changes under the frame, such as the client when the connection is
	// replaced, is read from here (bot-banner).
	const latest = useRef({ client, banner, onGone, onRefused });
	latest.current = { client, banner, onGone, onRefused };
	// The page is built once for its content revision, with the data of that
	// moment. Later data reaches it as a notification.
	const [html] = useState(
		() =>
			buildViewDocument({
				html: banner.content,
				source: { kind: 'banner' },
				data: banner.data,
				fonts: BOT_VIEW_FONTS,
			}).html,
	);
	const sentRevision = useRef(banner.revision);

	const reporter = useMemo(
		() =>
			new BannerFitReporter({
				send: (fit) => {
					void latest.current.client.bannerFit(latest.current.banner.botId, fit).catch(() => {
						// Fit is information for the bot; a lost report is not the user's problem.
					});
				},
				now: () => Date.now(),
				setTimeout: (callback, ms) => window.setTimeout(callback, ms),
				clearTimeout: (handle) => window.clearTimeout(handle as number),
			}),
		[],
	);
	useEffect(() => () => reporter.stop(), [reporter]);

	const act = useCallback(
		async (actionId: string, values: BannerActionValues) => {
			const { client: currentClient, banner: current, onRefused: refused } = latest.current;
			refused(undefined);
			try {
				await currentClient.bannerAct(current.botId, {
					contentRevision: current.contentRevision,
					actionId,
					values,
					key: crypto.randomUUID(),
				});
			} catch (error) {
				refused(refusalText(error));
				throw error;
			}
		},
		[],
	);

	const { frameRef, bridgeRef } = useBotViewFrame(html, {
		onHeight: (height, frame) => {
			setReported(height);
			// The page's width, as the cap is chosen from: the server picks the
			// same layout and overflow from it.
			const page = frame.closest<HTMLElement>('.tds-page') ?? frame;
			reporter.measured({
				contentRevision: latest.current.banner.contentRevision,
				width: page.getBoundingClientRect().width,
				contentHeight: height,
			});
		},
		act,
		refused: (reason) => latest.current.onRefused(reason),
		onGone: () => latest.current.onGone(),
	});

	// The bot changed only the data or summary: the page hears it, and is not reloaded.
	useEffect(() => {
		if (banner.revision === sentRevision.current) return;
		sentRevision.current = banner.revision;
		bridgeRef.current?.sendData(banner.data, banner.summary);
	}, [banner.revision, banner.data, banner.summary, bridgeRef]);

	return (
		<iframe
			ref={frameRef}
			className="bots-banner__frame"
			data-terminay-bot-banner-frame={banner.contentRevision}
			title="Bot banner"
			src={appViewProxyUrl()}
			sandbox={APP_VIEW_SANDBOX}
			referrerPolicy="no-referrer"
			style={{ height: `${bannerFrameHeight(reported, cap)}px` }}
		/>
	);
}
