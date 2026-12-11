import { useEffect, useRef } from 'react';
import {
	DesktopPreviewHost,
	SandboxedWebPreviewHost,
	UnavailablePreviewHost,
	type PreviewHost,
} from './PreviewHost';
import {
	PreviewController,
	type PreviewControllerOptions,
	type PreviewResource,
} from './PreviewController';
import { PreviewStorageBroker } from './PreviewStorageBroker';
import type { MdxPreviewMessage } from './previewMessages';
import type { PreviewLinkState } from '../file-viewer/preview/htmlPreviewLinks';
import {
	PREVIEW_GESTURE_WINDOW_MS,
	previewFocusWasInvited,
	previewGestureInFrame,
	watchHostInput,
} from './previewGesture';
import { previewAcceptsFilesystemPath } from './previewRuntime';

export type { MdxPreviewMessage } from './previewMessages';
export { previewAcceptsFilesystemPath };

export function MdxPreview({
	runtimeId,
	bundle,
	storageKey,
	resources,
	fetchResource,
	onMessage,
	onExternalUrl,
}: {
	readonly runtimeId: string;
	readonly bundle: Uint8Array;
	readonly storageKey: string;
	readonly resources?: readonly PreviewResource[];
	readonly fetchResource?: PreviewControllerOptions['fetchResource'];
	readonly onMessage?: (message: MdxPreviewMessage) => void;
	readonly onExternalUrl?: (url: string) => void;
}) {
	const frame = useRef<HTMLIFrameElement>(null);
	// One link-and-download budget for this preview, kept when the controller
	// is rebuilt (ADR-0197).
	const linkState = useRef<PreviewLinkState>({
		lastOpenedAt: Number.NEGATIVE_INFINITY,
	});
	// The workspace's own input, watched for the life of this preview so that
	// a rebuilt controller keeps its history.
	const hostInput = useRef<ReturnType<typeof watchHostInput> | undefined>(
		undefined,
	);
	useEffect(() => {
		const watch = watchHostInput(window);
		hostInput.current = watch;
		return () => {
			watch.stop();
			if (hostInput.current === watch) hostInput.current = undefined;
		};
	}, []);
	useEffect(() => {
		const element = frame.current;
		if (element === null) return;
		const host: PreviewHost =
			window.terminayHost === undefined
				? new SandboxedWebPreviewHost(element)
				: new DesktopPreviewHost(element);
		if (!host.capability.available) {
			new UnavailablePreviewHost(host.kind);
			onMessage?.({
				version: 1,
				kind: 'diagnostic',
				runtimeId,
				message: 'Preview capability is unavailable on this host.',
			});
			return;
		}
		const controller = new PreviewController({
			runtimeId,
			bundle,
			storageKey,
			host,
			storage: new PreviewStorageBroker(window.localStorage),
			resources,
			fetchResource,
			onMessage,
			onExternalUrl,
			linkState: linkState.current,
			// One gesture, one action: the next needs a gesture of its own.
			minLinkIntervalMs: PREVIEW_GESTURE_WINDOW_MS,
			userActive: () =>
				previewGestureInFrame({
					hostActive: navigator.userActivation?.isActive === true,
					frameFocused: document.activeElement === element,
					now: performance.now(),
					lastHostInputAt:
						hostInput.current?.lastInputAt() ?? performance.now(),
				}),
		});
		const listener = (event: MessageEvent<unknown>) => {
			controller.handleMessage(event, element.contentWindow);
		};
		// The page may not take the keyboard itself: keys meant for the
		// workspace would then count as a gesture in the preview (ADR-0197).
		let pointerOverFrame = false;
		const onPointerEnter = () => {
			pointerOverFrame = true;
		};
		const onPointerLeave = () => {
			pointerOverFrame = false;
		};
		// Focus moving into a frame shows in the workspace only as its own blur.
		const onWindowBlur = () => {
			if (document.activeElement !== element) return;
			if (
				!previewFocusWasInvited({
					pointerOverFrame,
					now: performance.now(),
					lastHostKeyAt:
						hostInput.current?.lastKeyAt() ?? Number.NEGATIVE_INFINITY,
				})
			)
				element.blur();
		};
		element.addEventListener('pointerenter', onPointerEnter);
		element.addEventListener('pointerleave', onPointerLeave);
		window.addEventListener('blur', onWindowBlur);
		controller.track(() => {
			element.removeEventListener('pointerenter', onPointerEnter);
			element.removeEventListener('pointerleave', onPointerLeave);
			window.removeEventListener('blur', onWindowBlur);
		});
		window.addEventListener('message', listener);
		controller.track(() => window.removeEventListener('message', listener));
		void controller.attach(element);
		return () => {
			controller.dispose();
		};
	}, [
		bundle,
		fetchResource,
		onExternalUrl,
		onMessage,
		resources,
		runtimeId,
		storageKey,
	]);
	return (
		<iframe
			ref={frame}
			title="MDX preview"
			sandbox="allow-scripts"
			referrerPolicy="no-referrer"
			style={{
				display: 'block',
				width: '100%',
				height: '100%',
				minHeight: 240,
				border: 0,
			}}
		/>
	);
}
