import { Circle, CircleCheck } from 'lucide-react';
import { type MouseEvent, type ReactNode, useMemo } from 'react';
import { handleBotMarkdownClick } from './botMarkdown';
import { type WidgetPart, widgetParts } from './widgetModel';

/**
 * A bot message's widget, under its text (bot-live-messages). Only the parts
 * `widgetParts` knows are drawn; the bot's own markup never reaches the page.
 */
export function MessageWidget({
	widget,
	onContextMenu,
	onMouseDown,
}: Readonly<{
	widget: string;
	onContextMenu?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
	onMouseDown?: ((event: MouseEvent<HTMLElement>) => void) | undefined;
}>) {
	const parts = useMemo(() => {
		try {
			return widgetParts(widget);
		} catch {
			return [];
		}
	}, [widget]);
	if (parts.length === 0) return null;
	return (
		// biome-ignore lint/a11y/useKeyWithClickEvents: only its links act, and a link is pressed by keyboard as a click.
		// biome-ignore lint/a11y/noStaticElementInteractions: as above, the click belongs to a link inside.
		<div
			className="bots-widget"
			data-terminay-message-widget="true"
			onClick={handleBotMarkdownClick}
			onMouseDown={onMouseDown}
			onContextMenu={onContextMenu}
		>
			{nodes(parts)}
		</div>
	);
}

function Mark({ done }: Readonly<{ done: boolean }>) {
	const Icon = done ? CircleCheck : Circle;
	return (
		<span className="bots-widget__mark" data-done={done}>
			<Icon size={14} aria-hidden="true" />
			<span className="bots-visually-hidden">
				{done ? 'Done:' : 'Not done:'}{' '}
			</span>
		</span>
	);
}

function nodes(parts: readonly WidgetPart[]): ReactNode[] {
	return parts.map((part, index) =>
		typeof part === 'string' ? part : node(part, `${index}:${part.kind}`),
	);
}

function node(part: Exclude<WidgetPart, string>, key: string): ReactNode {
	switch (part.kind) {
		case 'break':
			return <br key={key} />;
		case 'check':
			return <Mark key={key} done={part.done} />;
		case 'progress':
			return (
				<progress
					key={key}
					className="bots-widget__progress"
					aria-label="Progress"
					value={part.value}
					max={part.max}
				/>
			);
		case 'checklist':
			return (
				<ul key={key} className="bots-widget__checks">
					{part.items.map((item, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a widget's items have no identity but their place.
						<li key={at} data-done={item.done}>
							<Mark done={item.done} />
							<span className="bots-widget__words">{nodes(item.children)}</span>
						</li>
					))}
				</ul>
			);
		case 'span':
			return (
				<span key={key} data-tone={part.tone}>
					{nodes(part.children)}
				</span>
			);
		case 'link':
			return (
				<a key={key} href={part.href} rel="noreferrer">
					{nodes(part.children)}
				</a>
			);
		case 'tag': {
			const Tag = part.tag;
			return <Tag key={key}>{nodes(part.children)}</Tag>;
		}
	}
}
