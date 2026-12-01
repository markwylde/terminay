/**
 * The What's New section: terminay.com's monthly post, framed (ADR-0137).
 *
 * The frame is cross-origin and sandboxed: no top navigation, popups, forms,
 * modals or permissions, and no referrer. The page may say it rendered, and
 * may ask for an `https` link to open in the user's browser; nothing else it
 * sends is heard.
 */

import {
	Actions,
	Banner,
	Button,
	Dark,
	Page,
	Placeholder,
} from '@terminay/design-system';
import { useCallback, useEffect, useRef, useState } from 'react';
import { openExternalUrl } from '../../host/nativeActions';
import { whatsNewStore } from './latestWhatsNew.ts';
import {
	parseWhatsNewMessage,
	WHATS_NEW_PAGE_URL,
	WHATS_NEW_SANDBOX,
	type WhatsNewAppearance,
	type WhatsNewLoadStatus,
	watchWhatsNewLoad,
	whatsNewEmbedUrl,
} from './whatsNewModel.ts';
import './whatsNew.css';

/**
 * Home and the workspace around it are drawn dark whatever the system prefers,
 * so the post is asked for in the same appearance. Following the system would
 * put a white page inside a dark workspace.
 */
const WORKSPACE_APPEARANCE: WhatsNewAppearance = 'dark';

export function WhatsNewPanel({ isVisible }: Readonly<{ isVisible: boolean }>) {
	const appearance = WORKSPACE_APPEARANCE;
	const frameRef = useRef<HTMLIFrameElement>(null);
	const [attempt, setAttempt] = useState(0);
	const [status, setStatus] = useState<WhatsNewLoadStatus>('loading');
	const watchRef = useRef<ReturnType<typeof watchWhatsNewLoad>>(undefined);

	// Each load (first open, Retry) gets its own watch.
	useEffect(() => {
		const watch = watchWhatsNewLoad({
			online: typeof navigator === 'undefined' || navigator.onLine !== false,
			onStatus: setStatus,
			setTimer: (callback, ms) => window.setTimeout(callback, ms),
			clearTimer: (handle) => window.clearTimeout(handle as number),
		});
		watchRef.current = watch;
		return () => watch.cancel();
	}, [appearance, attempt]);

	useEffect(() => {
		const onMessage = (event: MessageEvent) => {
			const message = parseWhatsNewMessage(
				event,
				frameRef.current?.contentWindow,
			);
			if (message === undefined) return;
			if (message.type === 'terminay.whats-new.ready')
				watchRef.current?.ready();
			else void openExternalUrl(message.url).catch(() => undefined);
		};
		window.addEventListener('message', onMessage);
		return () => window.removeEventListener('message', onMessage);
	}, []);

	// Being on screen is what reads the announced post.
	useEffect(() => {
		const store = whatsNewStore();
		store.setViewing(isVisible);
		return () => store.setViewing(false);
	}, [isVisible]);

	const retry = useCallback(() => setAttempt((value) => value + 1), []);
	const openInBrowser = useCallback(() => {
		void openExternalUrl(WHATS_NEW_PAGE_URL).catch(() => undefined);
	}, []);

	return (
		<Dark>
			<div className="whats-new" data-terminay-whats-new={status}>
				{status === 'failed' ? (
					<Page label="What's New">
						<Banner
							title="Couldn't load What's New"
							detail="Nothing else is affected. Check your connection, then try again, or read it in your browser."
							action={{ label: 'Retry', onPress: retry }}
							data={{ 'data-terminay-whats-new-notice': '' }}
						/>
						<Actions>
							<Button onClick={openInBrowser}>Open in browser</Button>
						</Actions>
					</Page>
				) : (
					<>
						<iframe
							key={`${appearance}:${attempt}`}
							ref={frameRef}
							className="whats-new__frame"
							title="What's New in Terminay"
							src={whatsNewEmbedUrl(appearance)}
							sandbox={WHATS_NEW_SANDBOX}
							referrerPolicy="no-referrer"
							allow=""
							data-terminay-whats-new-frame="true"
							aria-busy={status === 'loading'}
						/>
						{/* The post draws itself; until it says it has, its place
						    holds rows where its lines will be. */}
						{status === 'loading' ? (
							<div className="whats-new__loading">
								<Page label="What's New">
									<Placeholder
										rows={5}
										two
										waitingFor="Loading What's New from terminay.com"
									/>
								</Page>
							</div>
						) : null}
					</>
				)}
			</div>
		</Dark>
	);
}
