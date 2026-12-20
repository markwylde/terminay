/**
 * The edge of a side pane that faces the column beside it: the left edge of a
 * pane on the right of its row, such as Home's Pull Requests and Issues detail
 * preview, or the right edge of one on the left. It follows the workspace
 * separators' gesture rules: a drag starts from the drawn width and previews
 * live; releasing commits once, and only if the pointer moved; a cancelled
 * drag, a lost window, or unmounting commits nothing.
 */

import { useLayoutEffect, useRef } from 'react';
import './paneEdgeSeparator.css';

export type PaneEdgeSeparatorProps = Readonly<{
	/** Positions the separator in its row; the shared look comes with it. */
	className: string;
	/** The accessible name, say "Resize preview". */
	label: string;
	/** How far one arrow key moves the edge, in pixels. */
	step: number;
	/** Which side of its row the pane is on; the right unless said. */
	paneSide?: 'left' | 'right';
	/** Data attributes that identify this separator to tests and styles. */
	data?: Readonly<Record<`data-${string}`, string>>;
	/** The width the pane is drawn at now. */
	width: number;
	min: number;
	/** Where the column beside the pane is at its minimum; `Infinity` before the row is measured. */
	max: number;
	/** The width under a dragging pointer, or null when no drag is live. */
	onPreview: (width: number | null) => void;
	onCommit: (width: number) => void;
}>;

type Drag = {
	pointerId: number;
	startX: number;
	startWidth: number;
	latest: number;
	moved: boolean;
	removeListeners: () => void;
};

export function PaneEdgeSeparator({
	className,
	label,
	step: arrowStep,
	paneSide = 'right',
	data,
	width,
	min,
	max,
	onPreview,
	onCommit,
}: PaneEdgeSeparatorProps) {
	// Moving the edge away from the pane widens it.
	const widening = paneSide === 'left' ? 1 : -1;
	const dragRef = useRef<Drag | null>(null);
	const latest = useRef({ min, max, onPreview, onCommit });
	latest.current = { min, max, onPreview, onCommit };
	const clamp = (next: number) =>
		Math.min(
			latest.current.max,
			Math.max(latest.current.min, Math.round(next)),
		);

	const end = (commit: boolean) => {
		const drag = dragRef.current;
		if (drag === null) return;
		dragRef.current = null;
		drag.removeListeners();
		// The bounds may have moved since the pointer last did.
		const final = clamp(drag.latest);
		if (commit && drag.moved && final !== drag.startWidth)
			latest.current.onCommit(final);
		latest.current.onPreview(null);
	};
	const endRef = useRef(end);
	endRef.current = end;

	// Unmounting mid-drag, say because the pane closed, commits nothing. A
	// layout effect ends the drag in the commit that removes the handle: a
	// passive one runs a task later, and a pointerup can land in between.
	useLayoutEffect(() => () => endRef.current(false), []);

	return (
		<hr
			{...data}
			className={`pane-edge-separator ${className}`}
			aria-label={label}
			aria-orientation="vertical"
			aria-valuemin={min}
			aria-valuemax={Number.isFinite(max) ? max : undefined}
			aria-valuenow={width}
			aria-valuetext={`${width} pixels`}
			tabIndex={0}
			onKeyDown={(event) => {
				const step =
					event.key === 'ArrowLeft'
						? -arrowStep * widening
						: event.key === 'ArrowRight'
							? arrowStep * widening
							: 0;
				if (step === 0) return;
				event.preventDefault();
				event.stopPropagation();
				// Already at the bound it is drawn to: the chosen width stands.
				const next = clamp(width + step);
				if (next !== width) onCommit(next);
			}}
			onPointerDown={(event) => {
				if (event.button !== 0 || dragRef.current !== null) return;
				event.preventDefault();
				event.currentTarget.setPointerCapture?.(event.pointerId);
				const ownerWindow = event.currentTarget.ownerDocument.defaultView;
				const pointerId = event.pointerId;
				const onMove = (moveEvent: PointerEvent) => {
					const drag = dragRef.current;
					if (drag === null || moveEvent.pointerId !== pointerId) return;
					moveEvent.preventDefault();
					if (moveEvent.clientX !== drag.startX) drag.moved = true;
					const next = clamp(
						drag.startWidth + widening * (moveEvent.clientX - drag.startX),
					);
					if (next === drag.latest) return;
					drag.latest = next;
					latest.current.onPreview(next);
				};
				const onUp = (upEvent: PointerEvent) => {
					if (upEvent.pointerId !== pointerId) return;
					endRef.current(upEvent.type === 'pointerup');
				};
				const onBlur = () => endRef.current(false);
				// Losing pointer capture does not end the drag: the handle is thin
				// and a quick pointer leaves it while the button is still held.
				ownerWindow?.addEventListener('pointermove', onMove);
				ownerWindow?.addEventListener('pointerup', onUp);
				ownerWindow?.addEventListener('pointercancel', onUp);
				ownerWindow?.addEventListener('blur', onBlur);
				dragRef.current = {
					pointerId,
					startX: event.clientX,
					startWidth: width,
					latest: width,
					moved: false,
					removeListeners: () => {
						ownerWindow?.removeEventListener('pointermove', onMove);
						ownerWindow?.removeEventListener('pointerup', onUp);
						ownerWindow?.removeEventListener('pointercancel', onUp);
						ownerWindow?.removeEventListener('blur', onBlur);
					},
				};
			}}
		/>
	);
}
