import {
	Actions,
	Banner,
	Button,
	CardPart,
	Code,
	Dark,
	Form,
	formatDuration,
	IconButton,
	Log,
	Page,
	PageHeader,
	Placeholder,
	Row,
	Section,
	Status,
	StatusDot,
	type StatusName,
} from '@terminay/design-system';
import type { BotBuildProgress, BotBuildStepState } from '@terminay/protocol';
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import { buildAcknowledgementsFor } from './buildAcknowledgements';
import type { BotEngineView } from './useBotEngine';
import { useNow } from './useNow';

/** A build step's state in the shared status words. */
const STEP_STATUS: Record<
	BotBuildStepState,
	Readonly<{ status: StatusName; detail?: string }>
> = {
	pending: { status: 'queued' },
	running: { status: 'working' },
	completed: { status: 'done' },
	cached: { status: 'done', detail: 'cached' },
	failed: { status: 'failed' },
};
/** How many banners show each build, so a banner that moves is not "left". */
const mountedBanners = new Map<string, number>();

type BuildBannerProps = {
	engine: BotEngineView;
	label?: string;
	/** False while the surface holding the banner is hidden, e.g. a background tab. */
	visible?: boolean;
	/**
	 * Whether the progress page is open, when the owner keeps it: a banner that
	 * moves between surfaces (a compact workspace's page and a wide window's
	 * rail) keeps the page open across the move.
	 */
	open?: boolean;
	onOpenChange?: (open: boolean) => void;
};

export function BuildBanner(props: BuildBannerProps) {
	// Remount on a server switch: retained progress and seen state belong to
	// that server, as does the deferred retirement callback on unmount.
	return <ServerBuildBanner key={props.engine.serverId} {...props} />;
}

function ServerBuildBanner({
	engine,
	label,
	visible = true,
	open: openProp,
	onOpenChange,
}: BuildBannerProps) {
	const [ownOpen, setOwnOpen] = useState(false);
	const open = openProp ?? ownOpen;
	const setOpen = useCallback(
		(next: boolean) => {
			if (onOpenChange === undefined) setOwnOpen(next);
			else onOpenChange(next);
		},
		[onOpenChange],
	);
	const close = useCallback(() => setOpen(false), [setOpen]);
	const last = useRef<BotBuildProgress | null>(null);
	const banner = useRef<HTMLDivElement>(null);
	// The last build is kept only while status is being read again: a status
	// with no build (the image was deleted) clears it.
	if (engine.status) last.current = engine.status.build ?? null;
	const progress = engine.status?.build ?? last.current;
	const acknowledgements = buildAcknowledgementsFor(engine.serverId);
	const buildId = progress?.id ?? '';
	const mountKey = JSON.stringify([engine.serverId, buildId]);
	const completed = progress?.state === 'completed';
	const hidden = useSyncExternalStore(acknowledgements.subscribe, () =>
		acknowledgements.isHidden(buildId),
	);
	// Only a ready notice is ever hidden; progress and failures always show.
	const dismissed = completed && (hidden || progress?.acknowledged === true);
	// Seen-and-left retires after the last banner unmounts, so the sender is
	// kept where that late call can still reach it.
	const send = useRef(engine.acknowledgeImage);
	send.current = engine.acknowledgeImage;
	const dismissBuild = useCallback(
		(id: string) => acknowledgements.acknowledge(id, send.current),
		[acknowledgements],
	);
	useEffect(() => {
		const build = engine.status?.build;
		if (build) acknowledgements.reconcile(build, send.current);
	}, [engine.status, acknowledgements]);
	// A success notice needs to be seen once: leaving the surface after it was
	// shown (the tab hidden, or the banner unmounted) retires it.
	const seen = useRef<string>(undefined);
	useEffect(() => {
		const el = banner.current;
		if (!completed || dismissed || !visible || !el) return;
		const observer = new IntersectionObserver(([entry]) => {
			if (entry?.isIntersecting) seen.current = buildId;
		});
		observer.observe(el);
		return () => observer.disconnect();
	}, [completed, dismissed, visible, buildId]);
	useEffect(() => {
		if (!visible && completed && buildId && seen.current === buildId)
			dismissBuild(buildId);
	}, [visible, completed, buildId, dismissBuild]);
	// A banner that only moves (a compact page and a wide window's rail draw it
	// in different places) has not been left: another one for the same build
	// mounts in the same commit, and the notice stays.
	useEffect(() => {
		if (!buildId) return;
		mountedBanners.set(mountKey, (mountedBanners.get(mountKey) ?? 0) + 1);
		return () => {
			mountedBanners.set(mountKey, (mountedBanners.get(mountKey) ?? 1) - 1);
		};
	}, [buildId, mountKey]);
	useEffect(
		() => () => {
			const left = seen.current;
			if (!left) return;
			window.setTimeout(() => {
				const key = JSON.stringify([engine.serverId, left]);
				if ((mountedBanners.get(key) ?? 0) === 0) dismissBuild(left);
			}, 0);
		},
		[dismissBuild, engine.serverId],
	);
	if (!progress) return null;
	const running = progress.state === 'running';
	const activity = progress.steps
		.filter((s) => s.state === 'running')
		.at(-1)?.description;
	return (
		<>
			{dismissed ? null : (
				<div
					ref={banner}
					className="bots-build-banner"
					data-terminay-build-banner-state={progress.state}
				>
					<Row
						title={`${label ? `${label} · ` : ''}${
							running
								? (activity ?? 'Building bot image…')
								: completed
									? 'Bot image ready'
									: progress.state === 'interrupted'
										? 'Image build interrupted'
										: 'Image build failed'
						}`}
						mark={
							<StatusDot
								status={running ? 'working' : completed ? 'done' : 'failed'}
							/>
						}
						end="next"
						onPress={() => setOpen(true)}
						pressData={{ 'data-terminay-build-banner': '' }}
						action={
							/* Failures stay: the banner is their only route back to Retry. */
							completed ? (
								<IconButton
									icon="close"
									label="Dismiss"
									onClick={() => dismissBuild(buildId)}
									data-terminay-build-banner-dismiss
								/>
							) : undefined
						}
					/>
				</div>
			)}
			{open ? (
				<BuildProgressPage
					progress={progress}
					engine={engine}
					label={label}
					onBack={close}
				/>
			) : null}
		</>
	);
}
function BuildProgressPage({
	progress,
	engine,
	label,
	onBack,
}: {
	progress: BotBuildProgress | null;
	engine: BotEngineView;
	label?: string;
	onBack: () => void;
}) {
	const root = useRef<HTMLDivElement>(null);
	const now = useNow();
	const [detail, setDetail] = useState<BotBuildProgress | null>(null);
	const latest = useRef(progress);
	latest.current = progress;
	const reads = useMemo(
		() => ({ running: false, again: false, disposed: false }),
		[engine.readBuildProgress],
	);
	useEffect(() => {
		reads.disposed = false;
		return () => {
			reads.disposed = true;
		};
	}, [reads]);
	useEffect(() => {
		reads.again = true;
		if (reads.running) return;
		reads.running = true;
		void (async () => {
			try {
				do {
					reads.again = false;
					try {
						const snapshot = await engine.readBuildProgress();
						if (!reads.disposed && snapshot?.id === latest.current?.id)
							setDetail(snapshot);
					} catch {
						/* Keep the last authorized snapshot while reconnecting. */
					}
				} while (reads.again && !reads.disposed);
			} finally {
				reads.running = false;
			}
		})();
	}, [reads, engine.readBuildProgress, progress?.revision, progress?.id]);
	const steps = detail?.id === progress?.id ? detail?.steps : progress?.steps;

	const [log, setLog] = useState<string>();
	useEffect(() => setLog(undefined), [progress?.id]);
	useEffect(() => {
		const previous = document.activeElement as HTMLElement | null;
		root.current?.querySelector<HTMLButtonElement>('button')?.focus();
		const key = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				e.stopPropagation();
				onBack();
			}
			if (e.key !== 'Tab') return;
			const controls = [
				...(root.current?.querySelectorAll<HTMLElement>(
					'button,summary,[href],[tabindex="0"]',
				) ?? []),
			].filter((e) => e.getClientRects().length && !e.hasAttribute('disabled'));
			const first = controls[0],
				last = controls.at(-1);
			if (e.shiftKey && document.activeElement === first) {
				e.preventDefault();
				last?.focus();
			} else if (!e.shiftKey && document.activeElement === last) {
				e.preventDefault();
				first?.focus();
			}
		};
		document.addEventListener('keydown', key);
		return () => {
			document.removeEventListener('keydown', key);
			previous?.focus();
		};
	}, [onBack]);
	const elapsed = progress
		? Math.max(0, (progress.endedAt ?? now) - progress.startedAt)
		: 0;
	const outcome =
		progress?.state === 'completed'
			? 'Your bot image is ready'
			: progress?.state === 'failed'
				? 'Image build failed'
				: progress?.state === 'interrupted'
					? 'Image build interrupted'
					: 'Building your bot environment';
	const done =
		steps?.filter((s) => s.state === 'completed' || s.state === 'cached')
			.length ?? 0;
	const total = steps?.length ?? 0;
	const state: StatusName =
		progress?.state === 'completed'
			? 'done'
			: progress?.state === 'running' || !progress
				? 'working'
				: 'failed';
	const [outputOpen, setOutputOpen] = useState(false);
	useEffect(() => setOutputOpen(false), [progress?.id]);
	// Outside the window's root the shared parts have no sizes.
	const host = document.querySelector('.tds-root') ?? document.body;
	return createPortal(
		<Dark>
			<div
				className="bots-ui bots-sheet-backdrop"
				onMouseDown={(event) => {
					if (event.target === event.currentTarget) onBack();
				}}
			>
				<div
					ref={root}
					className="bots-sheet bots-build-page"
					role="dialog"
					aria-modal="true"
					aria-labelledby="bots-build-title"
					data-terminay-build-page
					data-terminay-build-id={progress?.id}
					data-terminay-build-state={progress?.state}
				>
					<Page
						label="Image build"
						header={
							<PageHeader
								title={
									<span id="bots-build-title" aria-live="polite">
										{outcome}
									</span>
								}
								actions={
									<IconButton
										icon="close"
										label="Close"
										shortcut="Esc"
										onClick={onBack}
									/>
								}
							/>
						}
					>
						<div
							className="bots-sheet__bar"
							data-status={state}
							role="progressbar"
							aria-label="Build progress"
							aria-valuemin={0}
							aria-valuemax={total}
							aria-valuenow={done}
						>
							<span style={{ width: `${total ? (done / total) * 100 : 0}%` }} />
						</div>
						{engine.error || !engine.status ? (
							<Banner
								role="status"
								title="Connection unavailable"
								detail="Reconnecting will restore the latest build progress."
							/>
						) : null}
						{progress?.previousImageAvailable &&
						progress.state !== 'completed' ? (
							<Banner
								role="status"
								title="Your previous successful image remains available"
							/>
						) : null}
						<Section title={`Bot environment${label ? ` · ${label}` : ''}`}>
							<Form card label="Build">
								{progress ? (
									<Row
										title="Build"
										value={
											<Status status={state} detail={formatDuration(elapsed)} />
										}
									/>
								) : (
									<Placeholder waitingFor="Reading build progress" />
								)}
								{progress ? (
									<Row title="Completed" value={`${done} of ${total} steps`} />
								) : null}
								{progress &&
								['failed', 'interrupted'].includes(progress.state) ? (
									<Actions>
										<Button
											kind="primary"
											off={engine.busy || !engine.status?.available}
											onClick={() => {
												if (engine.busy || !engine.status?.available) return;
												setLog(undefined);
												engine.buildImage();
											}}
										>
											Retry build
										</Button>
									</Actions>
								) : null}
							</Form>
						</Section>
						{steps && steps.length > 0 ? (
							<Section title="Steps">
								<Form card label="Image build steps">
									{/* biome-ignore lint/a11y/useSemanticElements: the card's parts are divs. */}
									<div role="list" aria-label="Image build steps">
										{steps.map((step) => (
											<BuildStep
												key={`${progress?.id}:${step.id}`}
												step={step}
											/>
										))}
									</div>
									{progress?.truncated ? (
										<CardPart help="Some output is unavailable after restart or was truncated to keep this view bounded." />
									) : null}
								</Form>
							</Section>
						) : null}
						{progress ? (
							<Section title="Output" key={progress.id}>
								<Form card label="Output">
									<Row
										title="All build output"
										detail="The most recent 256 KiB is retained"
										action={
											<Button
												aria-expanded={outputOpen}
												onClick={() => {
													setOutputOpen((was) => !was);
													if (!outputOpen)
														void engine
															.readBuildLog()
															.then(setLog, () =>
																setLog('Build output is unavailable.'),
															);
												}}
											>
												{outputOpen ? 'Hide' : 'Show'}
											</Button>
										}
									/>
									{outputOpen ? (
										<CardPart className="bots-build-output">
											{log === undefined ? (
												<Placeholder waitingFor="Reading output" />
											) : (
												<Log lines={log.split('\n')} label="All build output" />
											)}
										</CardPart>
									) : null}
								</Form>
							</Section>
						) : null}
					</Page>
				</div>
			</div>
		</Dark>,
		host,
	);
}

function BuildStep({ step }: { step: BotBuildProgress['steps'][number] }) {
	const [open, setOpen] = useState(step.state === 'failed');
	useEffect(() => {
		if (step.state === 'failed') setOpen(true);
	}, [step.state]);
	const { status, detail } = STEP_STATUS[step.state];
	return (
		// biome-ignore lint/a11y/useSemanticElements: the card's parts are divs.
		<div role="listitem" data-terminay-build-step={step.state}>
			<Row
				title={
					// biome-ignore lint/a11y/useSemanticElements: a heading inside the row's title, which is a span.
					<span role="heading" aria-level={3}>
						{step.description}
					</span>
				}
				wrap
				value={<Status status={status} detail={detail} />}
				action={
					step.log ? (
						<Button
							kind="quiet"
							aria-expanded={open}
							aria-label={`${open ? 'Hide' : 'Show'} output for ${step.description}`}
							onClick={() => setOpen((v) => !v)}
						>
							{open ? 'Hide output' : 'Show output'}
						</Button>
					) : undefined
				}
			/>
			{step.log && open ? (
				<CardPart
					className="bots-build-output"
					help={
						step.truncated
							? 'Showing the most recent output for this step.'
							: undefined
					}
				>
					<Code>{step.log}</Code>
				</CardPart>
			) : null}
		</div>
	);
}
