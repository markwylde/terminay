/**
 * The workflow options menu (ADR-0128): a ⋯ control on the expanded panel,
 * the collapsed rail, the expanded drawer and the collapsed strip. It chooses
 * the device's layout and is the only place a workflow is removed. Every key
 * pressed while it is open is the menu's, never the terminal's.
 */

import type {
	SessionWorkflow,
	WorkflowClient,
	WorkflowTarget,
} from '@terminay/client-core';
import { Button, Dark, Popup } from '@terminay/design-system';
import { Check, Ellipsis } from 'lucide-react';
import { type KeyboardEvent, useEffect, useId, useRef, useState } from 'react';
import {
	setWorkflowLayout,
	setWorkflowPanelNotes,
	useWorkflowLayout,
	useWorkflowPanelNotes,
	type WorkflowLayout,
} from './workflowPanelSetting';
import { type WorkflowPanelNotes, workflowHeading } from './workflowPanelModel';

export interface WorkflowOptionsMenuProps {
	readonly view: SessionWorkflow;
	readonly target: WorkflowTarget;
	readonly client?: WorkflowClient;
}

const LAYOUTS: readonly [WorkflowLayout, string, string][] = [
	['vertical', 'Vertical', 'Side panel'],
	['horizontal', 'Horizontal', 'Bottom drawer'],
];

const NOTES: readonly [WorkflowPanelNotes, string][] = [
	['full', 'Full'],
	['short', '2 lines'],
	['current', 'Current only'],
];

export function WorkflowOptionsMenu(props: WorkflowOptionsMenuProps) {
	const layout = useWorkflowLayout();
	const notes = useWorkflowPanelNotes();
	const [open, setOpen] = useState(false);
	const [confirming, setConfirming] = useState(false);
	const [failed, setFailed] = useState(false);
	const [pending, setPending] = useState(false);
	const buttonRef = useRef<HTMLButtonElement | null>(null);
	const menuRef = useRef<HTMLDivElement | null>(null);
	const menuId = useId();

	const close = (returnFocus: boolean) => {
		setOpen(false);
		setConfirming(false);
		setFailed(false);
		if (returnFocus) buttonRef.current?.focus();
	};

	const firstControl = () =>
		menuRef.current?.querySelector<HTMLElement>('[aria-checked="true"]') ??
		menuRef.current?.querySelector<HTMLElement>('button');

	// Focus the checked layout, or the confirmation's Cancel, as the menu changes.
	// Opening it from a pane that was not active makes the pane focus its
	// terminal just after; take the focus back once that has happened.
	useEffect(() => {
		if (!open) return;
		const focusFirst = () => {
			const menu = menuRef.current;
			if (menu === null || menu.contains(menu.ownerDocument.activeElement))
				return;
			firstControl()?.focus();
		};
		focusFirst();
		const view = menuRef.current?.ownerDocument.defaultView;
		const frame = view?.requestAnimationFrame(() =>
			view.requestAnimationFrame(focusFirst),
		);
		return () => {
			if (frame !== undefined) view?.cancelAnimationFrame(frame);
		};
	}, [open, confirming]);

	// Arrows, Home and End move among the menu's buttons. The popup closes it
	// on Escape and keeps every other key from the terminal behind it.
	const onMenuKeyDown = (event: KeyboardEvent) => {
		if (
			event.key !== 'ArrowDown' &&
			event.key !== 'ArrowUp' &&
			event.key !== 'Home' &&
			event.key !== 'End'
		)
			return;
		event.preventDefault();
		const items = [
			...(menuRef.current?.querySelectorAll<HTMLElement>(
				'button:not([disabled])',
			) ?? []),
		];
		if (items.length === 0) return;
		const at = items.indexOf(event.target as HTMLElement);
		const next =
			event.key === 'Home'
				? 0
				: event.key === 'End'
					? items.length - 1
					: (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) %
						items.length;
		items[next]?.focus();
	};

	const remove = () => {
		const client = props.client;
		if (client === undefined) return;
		setFailed(false);
		setPending(true);
		void client
			.remove(props.target, props.view.id)
			.then(() => close(false))
			.catch(() => setFailed(true))
			.finally(() => setPending(false));
	};

	const name =
		props.view.state === 'attached'
			? workflowHeading(props.view.workflow)
			: 'this workflow';

	return (
		<span className="workflow-options">
			<button
				ref={buttonRef}
				type="button"
				className="workflow-toggle workflow-options-button"
				aria-label="Workflow options"
				title="Workflow options"
				aria-haspopup="menu"
				aria-expanded={open}
				aria-controls={open ? menuId : undefined}
				onKeyDown={(event) => {
					// With the menu closed, Escape belongs to whatever holds the button (an overlay closes).
					if (event.key === 'Escape' && !open) return;
					event.stopPropagation();
					if (event.key === 'ArrowDown' && !open) {
						event.preventDefault();
						setOpen(true);
					}
				}}
				onClick={() => (open ? close(true) : setOpen(true))}
			>
				<Ellipsis size={14} strokeWidth={2} aria-hidden="true" />
			</button>
			{/* Mounted only while open: the popup needs the design root, which a static render of the panel has not. */}
			{open ? (
				<Dark>
					<Popup
						open={open}
						onClose={() => close(false)}
						anchor={buttonRef}
						title="Workflow options"
						kind="panel"
						width={236}
						focus={firstControl}
						onKeyDown={onMenuKeyDown}
					>
						<div
							ref={menuRef}
							id={menuId}
							className="workflow-menu"
							role="menu"
							aria-label="Workflow options"
						>
							{confirming ? (
								<div className="workflow-menu-confirm">
									<p>
										Remove <b>{name}</b> from this terminal? The agent keeps
										working; Terminay stops tracking its steps.
									</p>
									{failed ? (
										<p className="workflow-error" role="alert">
											The workflow could not be removed.
										</p>
									) : null}
									<div className="workflow-menu-confirm-actions">
										<Button
											role="menuitem"
											onClick={() => {
												setConfirming(false);
												setFailed(false);
											}}
										>
											Cancel
										</Button>
										<Button
											role="menuitem"
											kind="danger-filled"
											busy={pending}
											onClick={remove}
										>
											Remove
										</Button>
									</div>
								</div>
							) : (
								<>
									<span className="workflow-menu-label" aria-hidden="true">
										Show as
									</span>
									{LAYOUTS.map(([value, label, hint]) => (
										<button
											key={value}
											type="button"
											role="menuitemradio"
											aria-checked={layout === value}
											className="workflow-menu-item"
											onClick={() => {
												setWorkflowLayout(value);
												close(true);
											}}
										>
											<span className="workflow-menu-check" aria-hidden="true">
												{layout === value ? (
													<Check size={13} strokeWidth={2.4} />
												) : null}
											</span>
											<LayoutGlyph layout={value} />
											<span className="workflow-menu-text">
												{label}
												<small aria-hidden="true">{hint}</small>
											</span>
										</button>
									))}
									{layout === 'vertical' ? (
										<>
											<hr className="workflow-menu-rule" />
											<span className="workflow-menu-label" aria-hidden="true">
												Step notes
											</span>
											{NOTES.map(([value, label]) => (
												<button
													key={value}
													type="button"
													role="menuitemradio"
													aria-checked={notes === value}
													aria-label={`Step notes: ${label}`}
													className="workflow-menu-item workflow-menu-item--plain"
													onClick={() => {
														setWorkflowPanelNotes(value);
														close(true);
													}}
												>
													<span
														className="workflow-menu-check"
														aria-hidden="true"
													>
														{notes === value ? (
															<Check size={13} strokeWidth={2.4} />
														) : null}
													</span>
													<span className="workflow-menu-text">{label}</span>
												</button>
											))}
										</>
									) : null}
									{props.client === undefined ? null : (
										<>
											<hr className="workflow-menu-rule" />
											<button
												type="button"
												role="menuitem"
												className="workflow-menu-item workflow-menu-item--danger"
												onClick={() => setConfirming(true)}
											>
												Remove workflow…
											</button>
										</>
									)}
								</>
							)}
						</div>
					</Popup>
				</Dark>
			) : null}
		</span>
	);
}

function LayoutGlyph({ layout }: { readonly layout: WorkflowLayout }) {
	return (
		<svg
			className="workflow-menu-glyph"
			width="18"
			height="18"
			viewBox="0 0 18 18"
			aria-hidden="true"
		>
			<rect x="1.5" y="2.5" width="15" height="13" rx="2" />
			<path d={layout === 'vertical' ? 'M11.5 2.5v13' : 'M1.5 11h15'} />
		</svg>
	);
}
