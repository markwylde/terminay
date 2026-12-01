import { Banner, Button, Dark } from '@terminay/design-system';
import { Sparkles } from 'lucide-react';
import type { JSX, MouseEvent } from 'react';
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
	releaseNoteLinkTarget,
	releaseTrackLabel,
	renderReleaseNotesHtml,
} from '../appUpdateNotes';
import { openExternalUrl } from '../host/nativeActions';
import type { AppUpdateStatus } from '../types/terminay';
import { InPageWindow } from '../shared/inPageWindow/InPageWindow';
import './appUpdateDialog.css';

export interface AppUpdateDialogProps {
	status: AppUpdateStatus;
	open: boolean;
	isInstalling: boolean;
	installError: string | null;
	onClose: () => void;
	onInstall: () => void;
}

function handleNotesClick(event: MouseEvent<HTMLElement>): void {
	if (!(event.target instanceof Element)) return;
	const anchor = event.target.closest('a');
	if (!anchor) return;
	event.preventDefault();
	const target = releaseNoteLinkTarget(anchor.getAttribute('href'));
	if (target) void openExternalUrl(target);
}

export function AppUpdateDialog({
	status,
	open,
	isInstalling,
	installError,
	onClose,
	onInstall,
}: AppUpdateDialogProps): JSX.Element | null {
	const isReady = status.state === 'ready';
	const notes = useMemo(
		() =>
			(status.releaseNotes ?? []).map((note) => ({
				...note,
				html: renderReleaseNotesHtml(note.markdown),
			})),
		[status.releaseNotes],
	);

	if (!open) return null;

	const releaseUrl = status.releaseUrl;
	// A Nightly or Canary build is named for its track; a stable release
	// offered on a prerelease channel is just a release.
	const track = releaseTrackLabel(status.latestVersion);
	const summary = isReady
		? `Version ${status.latestVersion} has been downloaded. You're on ${status.currentVersion}. Restart to install it now, or it installs the next time you quit Terminay.`
		: status.state === 'downloading'
			? `Version ${status.latestVersion} is downloading. You're on ${status.currentVersion}. Restart to update appears here once the download has been verified.`
			: status.canInstallInPlace === true
				? `Version ${status.latestVersion} is available. You're on ${status.currentVersion}. It could not be downloaded, so get it from the release page.`
				: `Version ${status.latestVersion} is available. You're on ${status.currentVersion}. This installation can't update itself, so download it from the release page.`;

	// Portalled out of the title bar so its window-drag regions cannot sit
	// over the dialog.
	return createPortal(
		<InPageWindow
			icon={
				<Sparkles size={14} className="app-update-dialog__title-icon" />
			}
			kind={{ resizable: false, width: 560 }}
			name="app-update"
			title={`What's new in ${status.latestVersion ?? 'Terminay'}${track === null ? '' : ` (${track})`}`}
			onClose={onClose}
		>
			<Dark>
				<div
					className="app-update-dialog tds-alone"
					data-terminay-app-update-dialog="true"
				>
					<p className="app-update-dialog__summary">{summary}</p>

					<div className="app-update-dialog__notes">
						{notes.length > 0 ? (
							notes.map((note) => (
								<section
									key={note.version}
									className="app-update-dialog__release"
								>
									<h3 className="app-update-dialog__release-title">
										{note.url ? (
											<Button
												kind="quiet"
												onClick={() => void openExternalUrl(note.url as string)}
											>
												{note.version}
											</Button>
										) : (
											note.version
										)}
									</h3>
									<article
										className="app-update-dialog__markdown"
										onClick={handleNotesClick}
										// Rendered by renderReleaseNotesHtml: raw HTML escaped, no images.
										dangerouslySetInnerHTML={{ __html: note.html }}
									/>
								</section>
							))
						) : (
							<div className="app-update-dialog__empty" role="note">
								{status.releaseNotesError ??
									(status.releaseNotes === undefined ||
									status.releaseNotes === null
										? 'Loading release notes…'
										: 'No release notes were published for this update.')}
							</div>
						)}
					</div>

					{installError ? (
						<Banner
							role="alert"
							title="The update was not installed"
							detail={installError}
						/>
					) : null}

					<div className="app-update-dialog__actions">
						{isReady ? (
							<Button kind="primary" busy={isInstalling} onClick={onInstall}>
								{isInstalling ? 'Restarting…' : 'Restart to update'}
							</Button>
						) : null}
						{releaseUrl ? (
							<Button onClick={() => void openExternalUrl(releaseUrl)}>
								Open release page
							</Button>
						) : null}
						<Button onClick={onClose}>Later</Button>
					</div>
				</div>
			</Dark>
		</InPageWindow>,
		document.body,
	);
}
