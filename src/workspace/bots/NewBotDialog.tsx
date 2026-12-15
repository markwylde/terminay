/**
 * New bot: the few choices a bot needs before it exists. Everything else is
 * set in its Profile and Agent tabs; Agent opens as soon as the bot is created.
 */

import {
	Banner,
	Button,
	Choice,
	Dark,
	DialogActions,
	Field,
	Form,
	IconButton,
	isImeComposing,
} from '@terminay/design-system';
import type { BotAvatarStyle } from '@terminay/protocol';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BotAvatar } from './BotAvatar';
import { agentStateLabel, groupAgents } from './BotProfilePanel';
import { refusalText, type ServerBots } from './useServerBots';

const COLOURS = [
	{ value: '#7cc4f5', label: 'Blue' },
	{ value: '#b48cf5', label: 'Purple' },
	{ value: '#f5a97c', label: 'Orange' },
	{ value: '#7cf5b4', label: 'Green' },
	{ value: '#f57ca8', label: 'Pink' },
	{ value: '#f5d97c', label: 'Yellow' },
] as const;

export function NewBotDialog({
	servers,
	onClose,
	onCreated,
}: Readonly<{
	servers: ReadonlyMap<string, ServerBots>;
	onClose: () => void;
	onCreated: (serverId: string, botId: string) => void;
}>) {
	const serverList = useMemo(() => [...servers.values()], [servers]);
	const [serverId, setServerId] = useState(serverList[0]?.serverId ?? '');
	const server = servers.get(serverId);
	const agents = server?.agents ?? [];
	const [name, setName] = useState('');
	const [agentId, setAgentId] = useState('');
	const [avatarStyle, setAvatarStyle] = useState<BotAvatarStyle>('critter');
	const [avatar, setAvatar] = useState('');
	const [colour, setColour] = useState<string>(COLOURS[0].value);
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState<string>();
	const [asked, setAsked] = useState(false);
	const nameRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

	useEffect(() => nameRef.current?.focus(), []);
	useEffect(() => {
		if (!agents.some((agent) => agent.id === agentId))
			setAgentId(agents[0]?.id ?? '');
	}, [agents, agentId]);
	useEffect(() => {
		const onKey = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && !isImeComposing(event)) onClose();
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, [onClose]);

	const agent = agents.find((candidate) => candidate.id === agentId);
	const avatarInvalid =
		avatarStyle === 'character' &&
		[...avatar].length > 2 &&
		!/^\p{Extended_Pictographic}/u.test(avatar);
	const canCreate =
		server !== undefined &&
		name.trim().length > 0 &&
		agent !== undefined &&
		!avatarInvalid;

	const options = useMemo(
		() =>
			groupAgents(agents).flatMap((group) =>
				group.agents.map((candidate) => ({
					value: candidate.id,
					label: candidate.displayName,
					group: group.extension,
					detail: `${agentStateLabel(candidate.status)}${candidate.autonomousOnly ? ' · Autonomous only' : ''}`,
				})),
			),
		[agents],
	);

	const submit = () => {
		setAsked(true);
		if (name.trim().length === 0) return 'name';
		if (avatarInvalid) return 'avatar';
		if (agent === undefined) return 'agent';
		if (!canCreate || busy) return undefined;
		setBusy(true);
		setError(undefined);
		server.client
			.save({
				name: name.trim(),
				agentId: agent.id,
				avatarStyle,
				colour,
				...(avatarStyle === 'character' && avatar.trim().length > 0
					? { avatar: avatar.trim() }
					: {}),
				...(agent.autonomousOnly ? { approvalMode: 'autonomous' } : {}),
			})
			.then((bot) => {
				server.refreshBot(bot.id);
				onCreated(server.serverId, bot.id);
			})
			.catch((cause: unknown) => {
				setError(refusalText(cause));
				setBusy(false);
			});
		return undefined;
	};

	return (
		<Dark>
			<div
				className="bots-modal"
				role="presentation"
				onMouseDown={(event) => {
					if (event.target === event.currentTarget) onClose();
				}}
			>
				<div
					className="bots-newbot tds-alone"
					role="dialog"
					aria-modal="true"
					aria-labelledby="bots-new-title"
					data-terminay-bots-new-dialog="true"
				>
					<header className="bots-newbot__head">
						<BotAvatar
							bot={{
								name: name.trim() || '?',
								colour,
								avatar,
								avatarStyle,
							}}
							size="md"
						/>
						<h2 id="bots-new-title">New bot</h2>
						<IconButton icon="close" label="Close" onClick={onClose} />
					</header>
					{error ? (
						<Banner
							role="alert"
							title="The bot was not created"
							detail={error}
						/>
					) : null}
					<Form card label="New bot" onSubmit={submit}>
						<Field
							label="Name"
							name="name"
							inputRef={nameRef}
							value={name}
							maxLength={40}
							placeholder="Bird"
							onChange={setName}
							error={
								asked && name.trim().length === 0
									? 'Give the bot a name.'
									: undefined
							}
							data={{ 'data-terminay-bots-new-name': 'true' }}
						/>
						{serverList.length > 1 ? (
							<Choice
								label="Server"
								value={serverId}
								options={serverList.map((candidate) => ({
									value: candidate.serverId,
									label: candidate.label,
								}))}
								onChange={setServerId}
							/>
						) : null}
						<Choice
							label="Agent"
							value={agentId || null}
							options={options}
							off={agents.length === 0}
							placeholder="No agents available"
							onChange={setAgentId}
							error={
								asked && agent === undefined
									? agents.length === 0
										? 'No agent is installed. Agents come from extensions.'
										: 'Choose an agent.'
									: undefined
							}
							help="Agents come from extensions. You choose the model and sign-in on the bot's Agent tab."
							data={{ 'data-terminay-bots-new-agent': 'true' }}
						/>
						<Choice
							label="Avatar"
							value={avatarStyle}
							options={[
								{
									value: 'critter',
									label: 'Critter',
									detail: 'Drawn from the bot’s name',
								},
								{
									value: 'character',
									label: 'Character',
									detail: 'One emoji or character on a colour',
								},
							]}
							onChange={(next) => setAvatarStyle(next as BotAvatarStyle)}
							data={{ 'data-terminay-bots-new-avatar-style': 'true' }}
						/>
						{avatarStyle === 'character' ? (
							<>
								<Field
									label="Character"
									name="avatar"
									value={avatar}
									placeholder={[...name.trim()][0]?.toUpperCase() ?? 'B'}
									maxLength={8}
									onChange={setAvatar}
									error={
										avatarInvalid
											? 'The avatar is one emoji or one character.'
											: undefined
									}
									data={{ 'data-terminay-bots-new-avatar': 'true' }}
								/>
								<Choice
									label="Colour"
									value={colour}
									options={COLOURS.map((candidate) => ({
										value: candidate.value,
										label: candidate.label,
										mark: (
											<span
												className="bots-profile__swatch"
												style={{ background: candidate.value }}
											/>
										),
									}))}
									onChange={setColour}
									data={{ 'data-terminay-bots-new-colour': 'true' }}
								/>
							</>
						) : null}
						<DialogActions inset>
							<Button onClick={onClose}>Cancel</Button>
							<Button
								kind="primary"
								type="submit"
								busy={busy}
								data-terminay-bots-new-create="true"
							>
								Create bot
							</Button>
						</DialogActions>
					</Form>
				</div>
			</div>
		</Dark>
	);
}
