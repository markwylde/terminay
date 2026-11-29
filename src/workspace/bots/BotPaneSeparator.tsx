/**
 * The edge of a bot's side pane: the shared pane separator, offered only where
 * the pane can be resized.
 */

import { PaneEdgeSeparator } from '../../components/PaneEdgeSeparator';
import { BOT_PANE_RESIZE_STEP, type BotPane } from './botPaneWidth';
import type { BotPaneWidth } from './useBotPaneWidth';

type SeparatorLook = Pick<
	Parameters<typeof PaneEdgeSeparator>[0],
	'className' | 'data' | 'label' | 'paneSide'
>;

const LOOKS: Readonly<Record<BotPane, SeparatorLook>> = {
	botsRail: {
		className: 'bots-rail__separator',
		label: 'Resize rail',
		data: { 'data-bots-rail-separator': 'true' },
	},
	botThread: {
		className: 'bots-thread__separator',
		label: 'Resize thread',
		data: { 'data-bots-thread-separator': 'true' },
	},
	botList: {
		className: 'bots-slist__separator',
		label: 'Resize list',
		data: { 'data-bots-list-separator': 'true' },
		paneSide: 'left',
	},
	botFilesPreview: {
		className: 'bots-files__separator',
		label: 'Resize preview',
		data: { 'data-bots-files-separator': 'true' },
	},
};

export function BotPaneSeparator({
	pane,
	width,
}: Readonly<{ pane: BotPane; width: BotPaneWidth }>) {
	if (!width.resizable) return null;
	return (
		<PaneEdgeSeparator
			{...LOOKS[pane]}
			step={BOT_PANE_RESIZE_STEP}
			width={width.drawn}
			min={width.bounds.min}
			max={width.bounds.max}
			onPreview={width.setPreview}
			onCommit={width.commit}
		/>
	);
}
