import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from 'react';
import { createPortal } from 'react-dom';

/** A window, or a frame standing in for one, narrower than this uses sheets. */
export const WIDE = 600;

type Root = {
	/** The window is under 600px, so overlays rise from its bottom. */
	narrow: boolean;
	layer: HTMLElement | null;
	/** Lets the host close an overlay on Back. Returns how to stop. */
	onOverlay?: (close: () => void) => () => void;
};

const RootContext = createContext<Root | null>(null);

export type DesignRootProps = {
	children: ReactNode;
	/** Forces sizes for a pointer. Left out, the device's main pointer decides. */
	pointer?: 'touch' | 'mouse';
	/** Called as an overlay opens, so the host can close it on Back. */
	onOverlay?: (close: () => void) => () => void;
	className?: string;
};

/** Wraps the window once. Holds sizes, and the layer overlays open in. */
export function DesignRoot({ children, pointer, onOverlay, className }: DesignRootProps) {
	const [layer, setLayer] = useState<HTMLElement | null>(null);
	const [narrow, setNarrow] = useState(false);
	useLayoutEffect(() => {
		if (!layer) return;
		const measure = () => setNarrow(layer.clientWidth < WIDE);
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(layer);
		return () => observer.disconnect();
	}, [layer]);
	const value = useMemo(() => ({ narrow, layer, onOverlay }), [narrow, layer, onOverlay]);
	return (
		<RootContext.Provider value={value}>
			<div
				className={`tds-root${className ? ` ${className}` : ''}`}
				data-tds-pointer={pointer}
				style={{ display: 'contents' }}
			>
				{children}
				<div className="tds-layer" ref={setLayer} />
			</div>
		</RootContext.Provider>
	);
}

export function useRoot(): Root {
	const root = useContext(RootContext);
	if (!root) throw new Error('Design system components need a DesignRoot above them.');
	return root;
}

/** The colours a part of the window is held to, or null to follow the system. */
export const SchemeContext = createContext<'dark' | null>(null);

/**
 * Keeps what is inside it dark whatever the system's setting, along with the
 * menus, sheets and confirmations opened from it. For a screen that sits in a
 * workspace with no light theme.
 */
export function Dark({ children }: { children: ReactNode }) {
	return (
		<SchemeContext.Provider value="dark">
			<div className="tds-dark" style={{ display: 'contents' }}>
				{children}
			</div>
		</SchemeContext.Provider>
	);
}

/** Renders into the window's overlay layer, in the colours of where it was opened. */
export function Layer({ children }: { children: ReactNode }) {
	const { layer } = useRoot();
	const scheme = useContext(SchemeContext);
	if (!layer) return null;
	return createPortal(
		scheme ? (
			<div className="tds-dark" style={{ display: 'contents' }}>
				{children}
			</div>
		) : (
			children
		),
		layer,
	);
}

/** The overlays open now, oldest first. Only a dialog's control opens a second one. */
const openOverlays: (() => void)[] = [];

/** Inside an overlay, such as a confirmation's choice: what opens here opens over it. */
const InsideOverlay = createContext(false);

/** Marks what it holds as part of an open overlay, so its menus do not close that overlay. */
export function OverlayContent({ children }: { children: ReactNode }) {
	return <InsideOverlay.Provider value={true}>{children}</InsideOverlay.Provider>;
}

/**
 * Only one overlay is open at a time, and Back closes it. One opened from
 * inside another, such as a choice's menu in a confirmation, opens over it;
 * any other overlay closes every open one first, newest first.
 */
export function useOnlyOverlay(open: boolean, close: () => void) {
	const { onOverlay } = useRoot();
	const inside = useContext(InsideOverlay);
	const latest = useRef(close);
	latest.current = close;
	const onOverlayRef = useRef(onOverlay);
	onOverlayRef.current = onOverlay;
	useLayoutEffect(() => {
		if (!open) return;
		const mine = () => latest.current();
		if (!inside) for (const other of [...openOverlays].reverse()) other();
		openOverlays.push(mine);
		const stop = onOverlayRef.current?.(mine);
		return () => {
			const at = openOverlays.indexOf(mine);
			if (at >= 0) openOverlays.splice(at, 1);
			stop?.();
		};
	}, [open, inside]);
}

/** Focuses `to` on open and returns focus to where it was on close. */
export function useFocusReturn(open: boolean, to: () => HTMLElement | null | undefined) {
	const latest = useRef(to);
	latest.current = to;
	useLayoutEffect(() => {
		if (!open) return;
		const before = document.activeElement as HTMLElement | null;
		latest.current()?.focus({ preventScroll: true });
		return () => {
			// Focus may already have been moved on purpose, so only take it
			// back if it was dropped with the overlay.
			const now = document.activeElement;
			if (now && now !== document.body && !now.closest('.tds-layer')) return;
			if (before?.isConnected) before.focus({ preventScroll: true });
		};
	}, [open]);
}

/** Whether `ref` is at least `width` wide. */
export function useWide(width: number): [(element: HTMLElement | null) => void, boolean] {
	const [wide, setWide] = useState(false);
	const observer = useRef<ResizeObserver | null>(null);
	const ref = useCallback(
		(element: HTMLElement | null) => {
			observer.current?.disconnect();
			observer.current = null;
			if (!element) return;
			const measure = () => setWide(element.clientWidth >= width);
			measure();
			observer.current = new ResizeObserver(measure);
			observer.current.observe(element);
		},
		[width],
	);
	return [ref, wide];
}
