/** Messages sent from this chat that the server has not stored yet: each as
 * your message, marked Sending… or Not sent with Retry and Discard
 * (bot-message-log: Messages send at once). */

import { Button, formatSize } from '@terminay/design-system';
import { FileText, User } from 'lucide-react';
import { Fragment, type Ref, useState } from 'react';
import {
	type PictureSize,
	THUMBNAIL_SIDE,
	thumbnailSize,
} from './attachmentThumbnail';
import { needsSignIn, type OutboxEntry } from './outboxModel';

/** An image on its way, at the size it keeps once stored. It is not painted
 * until its shape is known, so it is never seen at another size. */
function SendingImage({ url, name }: Readonly<{ url: string; name: string }>) {
	const [size, setSize] = useState<PictureSize>();
	const [failed, setFailed] = useState(false);
	return (
		<img
			className="bots-thumb"
			src={url}
			alt={name}
			width={size?.width ?? THUMBNAIL_SIDE}
			height={size?.height ?? THUMBNAIL_SIDE}
			style={size || failed ? undefined : { visibility: 'hidden' }}
			onLoad={({ currentTarget: image }) =>
				setSize(
					thumbnailSize({
						width: image.naturalWidth,
						height: image.naturalHeight,
					}),
				)
			}
			onError={() => setFailed(true)}
		/>
	);
}

export function BotOutgoing({
	entries,
	onRetry,
	onDiscard,
	onSignIn,
	containerRef,
}: Readonly<{
	/** The rows' container, always present so the log can follow its size. */
	containerRef?: Ref<HTMLDivElement>;
	entries: readonly OutboxEntry[];
	onRetry: (key: string) => void;
	onDiscard: (key: string) => void;
	onSignIn: () => void;
}>) {
	return (
		// The wrapper is always there, so the log can watch its size; the
		// rows' transcript container exists only while there are rows.
		<div ref={containerRef} data-terminay-bot-outgoing-rows="">
			{entries.length ? (
				<div className="bots-tx bots-tx--chat bots-outgoing">
					{entries.map((entry) => {
						const failed = entry.state === 'failed';
						const images = entry.files.flatMap(({ key, name, url }) =>
								url ? [{ key, name, url }] : [],
							),
							files = entry.files.filter((file) => !file.url);
						return (
							<div
								key={entry.key}
								className="bots-msg bots-msg--user"
								data-terminay-bot-outgoing={entry.key}
								data-state={failed ? 'failed' : 'sending'}
							>
								<span className="bots-msg__you" aria-hidden="true">
									<User size={16} />
								</span>
								<div className="bots-msg__main">
									<div className="bots-msg__head">
										<span className="bots-msg__who">You</span>
										<span className="bots-outgoing__state" role="status">
											{failed ? 'Not sent' : 'Sending…'}
										</span>
									</div>
									<div className="bots-outgoing__content">
										{entry.text ? (
											<div className="bots-msg__body bots-msg__body--plain">
												{entry.text}
											</div>
										) : null}
										{images.length ? (
											<div className="bots-outgoing__images">
												{images.map((file) => (
													<Fragment key={file.key}>
														<SendingImage url={file.url} name={file.name} />{' '}
													</Fragment>
												))}
											</div>
										) : null}
										{files.length ? (
											<ul
												className="bots-msg__files"
												aria-label="Attached files"
											>
												{files.map((file) => (
													<li key={file.key} className="bots-outgoing__file">
														<FileText size={16} aria-hidden="true" />
														<span
															className="bots-outgoing__name"
															title={file.name}
														>
															{file.name}
														</span>
														<span className="bots-outgoing__size">
															{formatSize(file.file.size)}
														</span>
													</li>
												))}
											</ul>
										) : null}
									</div>
									{failed ? (
										<div className="bots-outgoing__failure">
											<span
												className="bots-outgoing__reason"
												role="alert"
												data-terminay-bot-chat-error="true"
											>
												{entry.error}
											</span>
											<span className="bots-outgoing__actions">
												{needsSignIn(entry.error) ? (
													<Button
														kind="quiet"
														data-terminay-bot-open-signin="true"
														onClick={onSignIn}
													>
														Open Sign-in
													</Button>
												) : null}
												<Button
													kind="quiet"
													data-terminay-bot-outgoing-discard="true"
													onClick={() => onDiscard(entry.key)}
												>
													Discard
												</Button>
												<Button
													data-terminay-bot-outgoing-retry="true"
													onClick={() => onRetry(entry.key)}
												>
													Retry
												</Button>
											</span>
										</div>
									) : null}
								</div>
							</div>
						);
					})}
				</div>
			) : null}
		</div>
	);
}
