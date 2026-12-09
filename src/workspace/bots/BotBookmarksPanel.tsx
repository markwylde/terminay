import {
	Banner,
	Body,
	EmptyState,
	Form,
	formatWhen,
	MenuButton,
	Row,
	Section,
} from '@terminay/design-system';
import type { BotBookmark, BotProfile } from '@terminay/protocol';
import { Bookmark, MessagesSquare } from 'lucide-react';
import { useMemo, useState } from 'react';
import { UndoToast, useHeldRemovals } from '../../shared/useUndoableRemovals';
import { BotBookmarkDialog } from './BotBookmarkDialog';
import {
	bookmarkClient,
	removeBookmarkWithUndo,
	saveBookmark,
} from './bookmarkActions';
import {
	type BookmarkConnection,
	bookmarkExcerptLine,
	bookmarkTitle,
	bookmarkUndoScope,
} from './bookmarksModel';
import { guestAuthor } from './threadModel';
import type { ServerBots } from './useServerBots';

/**
 * A bot's bookmarks, most recently made first (bot-bookmarks). A row opens its
 * message in Chat; its More menu renames or removes it.
 */
export function BotBookmarksPanel({
	server,
	bot,
	bookmarks,
	status,
	onOpen,
}: Readonly<{
	server: ServerBots;
	bot: BotProfile;
	/** This bot's bookmarks, less any whose removal waits on its Undo. */
	bookmarks: readonly BotBookmark[];
	/** How the server's bookmarks were last read. */
	status: BookmarkConnection | undefined;
	onOpen: (bookmark: BotBookmark) => void;
}>) {
	const client = useMemo(() => bookmarkClient(server), [server]);
	const scope = bookmarkUndoScope(server.serverId, bot.id, 'place');
	const removals = useHeldRemovals(scope);
	const [renaming, setRenaming] = useState<BotBookmark>();
	const author = (bookmark: BotBookmark) =>
		bookmark.author === 'user'
			? 'You'
			: bookmark.authorBotId
				? guestAuthor(bookmark.authorBotId, server.bots).name
				: bot.name;
	return (
		<Body>
			<div className="bots-profile" data-terminay-bot-panel="bookmarks">
				<UndoToast scope={scope} />
				{removals.failure ? (
					<Banner
						role="alert"
						title={removals.failure.title}
						detail={removals.failure.detail}
					/>
				) : null}
				{status?.status === 'unavailable' ? (
					<Banner
						role="alert"
						title="Bookmarks could not be read"
						detail={status.error}
					/>
				) : null}
				<Section title="Bookmarks">
					<Form card label="Bookmarks">
						{bookmarks.length === 0 ? (
							<EmptyState
								text={
									status?.status === 'loading'
										? 'Loading bookmarks…'
										: 'No bookmarks yet. Bookmark a message from its menu.'
								}
							/>
						) : (
							<ul className="bots-bookmarks" aria-label="Bookmarks">
								{bookmarks.map((bookmark) => {
									const excerpt = bookmarkExcerptLine(bookmark);
									const facts = [
										bookmark.thread ? 'Thread' : undefined,
										author(bookmark),
										`Bookmarked ${formatWhen(bookmark.createdAt)}`,
									]
										.filter(Boolean)
										.join(' · ');
									return (
										<li
											key={bookmark.messageId}
											data-terminay-bot-bookmark-row={bookmark.messageId}
										>
											<Row
												mark={
													bookmark.thread ? (
														<MessagesSquare size={16} aria-hidden="true" />
													) : (
														<Bookmark size={16} aria-hidden="true" />
													)
												}
												title={bookmarkTitle(bookmark)}
												detail={excerpt ? `${excerpt} · ${facts}` : facts}
												onPress={() => onOpen(bookmark)}
												action={
													client ? (
														<MenuButton
															icon="more"
															label={`Bookmark actions for ${bookmarkTitle(bookmark)}`}
															data={{
																'data-terminay-bot-bookmark-more':
																	bookmark.messageId,
															}}
															items={[
																{
																	id: 'rename',
																	label: 'Rename bookmark…',
																	onSelect: () => setRenaming(bookmark),
																},
																{
																	id: 'remove',
																	label: 'Remove bookmark',
																	onSelect: () =>
																		removeBookmarkWithUndo(
																			scope,
																			client,
																			bookmark,
																		),
																},
															]}
														/>
													) : undefined
												}
											/>
										</li>
									);
								})}
							</ul>
						)}
					</Form>
				</Section>
				{renaming && client ? (
					<BotBookmarkDialog
						rename
						initialName={renaming.name}
						placeholder={renaming.excerpt}
						onCancel={() => setRenaming(undefined)}
						onSave={async (name) => {
							await saveBookmark(
								server.serverId,
								client,
								bot.id,
								renaming.messageId,
								name,
							);
							setRenaming(undefined);
						}}
					/>
				) : null}
			</div>
		</Body>
	);
}
