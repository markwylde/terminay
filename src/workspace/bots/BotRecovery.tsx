import { BotEnvironmentClient } from '@terminay/client-core';
import { Banner, Icon, useConfirm } from '@terminay/design-system';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { EngineSummary } from './BotsSection';
import { recoveryNotice } from './botsModel';
import { useBotEngine } from './useBotEngine';
import { refusalText, type ServerBots } from './useServerBots';

/** Shared recovery stays visible above Chat and every Configure panel. */
export function BotRecovery({
	server,
	botId,
	visible = true,
}: {
	server: ServerBots;
	botId: string;
	visible?: boolean;
}) {
	const engine = useBotEngine(server);
	const [error, setError] = useState<string>();
	const [busy, setBusy] = useState<'start' | 'recreate'>();
	const confirm = useConfirm();
	const state = server.environments.get(botId);
	// An out-of-date image is a routine update, built on the next start: only a
	// missing or failed image, or an engine fault, needs the engine card.
	const problem =
		!engine.status?.available ||
		engine.status.image.state === 'missing' ||
		engine.status.image.state === 'failed';
	const name = server.bots.find((bot) => bot.id === botId)?.name ?? 'This bot';
	const usable =
		engine.status?.available === true &&
		engine.status.image.state !== 'building';
	// Container updates are told on Environment › Overview from the bot's own
	// container; the shared image's state says nothing about this bot.
	const notice = usable ? recoveryNotice(name, state) : undefined;
	const action = async (recreate: boolean) => {
		setBusy(recreate ? 'recreate' : 'start');
		setError(undefined);
		try {
			await new BotEnvironmentClient(server.transport as never).lifecycle(
				botId,
				recreate ? 'recreate' : 'start',
				{ confirmed: recreate },
			);
			server.refreshBot(botId);
		} catch (cause) {
			setError(refusalText(cause));
		} finally {
			setBusy(undefined);
		}
	};
	const recreate = async () => {
		if (
			await confirm({
				title: `Recreate ${name}’s container?`,
				body: 'Recreating stops active sessions. The bot home is kept.',
				verb: 'Recreate',
			})
		)
			await action(true);
	};
	return (
		<div className="bots-recovery" data-terminay-bot-recovery>
			<EngineSummary
				engine={engine}
				label={undefined}
				compact
				hideReady={!problem && !engine.error}
				visible={visible}
			/>
			{notice ? (
				<>
					<Banner
						role="alert"
						mark={<Icon of={TriangleAlert} />}
						title={notice.title}
						detail={notice.detail}
						action={
							notice.create
								? {
										label: busy === 'start' ? 'Creating…' : notice.create,
										onPress: () => {
											if (busy === undefined) void action(false);
										},
									}
								: undefined
						}
						data={{ 'data-terminay-bot-recovery-notice': notice.kind }}
					/>
					{notice.recreate ? (
						<Banner
							title="Or recreate the container"
							detail="Recreating stops active sessions and keeps the bot home."
							action={{
								label:
									busy === 'recreate' ? 'Recreating…' : 'Recreate container…',
								onPress: () => {
									if (busy === undefined) void recreate();
								},
							}}
						/>
					) : null}
				</>
			) : null}
			{error ? (
				<Banner
					role="alert"
					title="The environment did not start"
					detail={error}
					data={{ 'data-terminay-bot-recovery-error': 'true' }}
				/>
			) : null}
		</div>
	);
}
