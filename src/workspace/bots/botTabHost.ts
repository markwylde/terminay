import type { BotEnvironmentSubTab } from './BotEnvironmentPanel';
import type { BotConfigTab } from './BotTab';

/**
 * What a Bots tab may ask of Home.
 *
 * The Bots section, each bot's chat tab and each bot's settings tab are Home
 * tabs, so Home owns opening, titling, and closing them. A bot's tabs are named
 * by its server and bot, so opening a bot that already has the tab brings that
 * tab forward.
 */

export type BotTabTarget = Readonly<{
	serverId: string;
	botId: string;
	/** Open in this mode; omitted keeps the tab's remembered mode. */
	mode?: 'chat' | 'configure';
	/** Open the settings on this place, such as Agent for a bot just created. */
	configTab?: BotConfigTab;
	/** With Environment, open this view of it, such as Files. */
	environmentTab?: BotEnvironmentSubTab;
	/** With Memories, select the memory index. */
	memoryIndex?: boolean;
	/** Bring this session forward in the tab, for a Needs you entry. */
	sessionId?: string;
	/** Bring this message into view in Chat, or open its thread. */
	messageId?: string;
	/** With a top-level message, open its thread too: a thread bookmark. */
	openThread?: boolean;
	/** Set afresh on each request, so the same message can be asked again. */
	focusNonce?: number;
}>;

/** Which of a bot's two tabs shows a target: its chat, or its settings. */
export type BotTabView = 'chat' | 'settings';

/**
 * A target that names Configure, one of its places, or a session is shown by
 * the bot's settings tab; anything else by its chat tab.
 */
export function botTabView(target: BotTabTarget): BotTabView {
	return target.mode === 'configure' ||
		target.configTab !== undefined ||
		target.sessionId !== undefined
		? 'settings'
		: 'chat';
}

/** A message attachment to preview in a tab of its own (ADR-0201). */
export type BotAttachmentTabTarget = Readonly<{
	serverId: string;
	botId: string;
	attachmentId: string;
	name: string;
	size: number;
}>;

export type BotTabHost = Readonly<{
	/** Open a bot's tab, or bring it forward. */
	openBot: (target: BotTabTarget) => void;
	/** Open an attachment's preview tab, or bring it forward. Left out where
	 * no tab can be opened, and attachments are then only saved. */
	openAttachment?: (target: BotAttachmentTabTarget) => void;
	/** Rename this tab, as a bot's rename retitles it. */
	setTitle: (title: string) => void;
	/** Close this tab, saying why when it was not the user's choice. */
	close: (why?: string) => void;
	/** Whether this tab is on screen; hidden tabs stay mounted. */
	isVisible: boolean;
	compact: boolean;
}>;
