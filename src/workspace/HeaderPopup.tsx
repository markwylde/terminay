import { Dark, Popup } from '@terminay/design-system';
import { type ReactNode, type RefObject, useMemo, useRef } from 'react';

/**
 * A window-header popover: the shared popup joined to its header button, held
 * dark as the header is (rule 27, ADR-0166). The header's buttons stay
 * pressable while it is open, so pressing its own button closes it and
 * pressing a neighbour's opens that one instead.
 */
export function HeaderPopup({
	anchor,
	open,
	onClose,
	title,
	width,
	children,
}: Readonly<{
	/** The header button, or the wrapper it is the first button of. */
	anchor: RefObject<HTMLElement | null>;
	open: boolean;
	onClose: () => void;
	/** Its spoken name, and the sheet's title on a narrow window. */
	title: string;
	width: number;
	children: ReactNode;
}>) {
	const body = useRef<HTMLDivElement>(null);
	// Given the control's wrapper, the button is its own first button.
	const button = useMemo<RefObject<HTMLElement | null>>(
		() => ({
			get current() {
				const node = anchor.current;
				return node instanceof HTMLButtonElement
					? node
					: (node?.querySelector<HTMLElement>(':scope > button') ?? null);
			},
		}),
		[anchor],
	);
	// The scrim leaves the header's buttons uncovered.
	const through = useMemo<RefObject<HTMLElement | null>>(
		() => ({
			get current() {
				return (
					button.current?.closest<HTMLElement>('.header-actions') ??
					button.current
				);
			},
		}),
		[button],
	);
	if (!open) return null;
	// A render with no document, such as a static render of the header, has no
	// overlay layer: the panel is drawn in place so its content still reads.
	if (typeof document === 'undefined') return <>{children}</>;
	return (
		<Dark>
			<Popup
				anchor={button}
				focus={() => body.current}
				kind="panel"
				onClose={onClose}
				open={open}
				through={through}
				title={title}
				width={width}
			>
				<div className="header-popup" ref={body} tabIndex={-1}>
					{children}
				</div>
			</Popup>
		</Dark>
	);
}
