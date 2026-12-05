import { Avatar, type AvatarState } from '@markwylde/chara-react';
import type { BotProfile } from '@terminay/protocol';
import { useId } from 'react';
import { type BotActivity, botAvatarStyle, initials } from './botsModel';
import { useBotAvatarsAnimated } from './useBotAvatarsAnimated';

const ACTIVITY_DOT: Readonly<Record<BotActivity, string>> = {
	idle: 'var(--bots-done-dot)',
	'needs-you': 'var(--bots-need-dot)',
	queued: 'var(--bots-start)',
	stopped: 'var(--bots-idle-dot)',
	working: 'var(--bots-work-dot)',
};

/** What an animated Critter does for each activity of an enabled bot. */
const CRITTER_STATE: Readonly<Record<BotActivity, AvatarState>> = {
	idle: 'idle',
	'needs-you': 'idle',
	queued: 'thinking',
	stopped: 'sleeping',
	working: 'working',
};

/** A `#rgb`/`#rrggbb` colour as the grey of the same luminance. */
function greyOf(colour: string): string {
	const hex = colour.trim().replace(/^#/, '');
	const full =
		hex.length === 3
			? hex
					.split('')
					.map((c) => c + c)
					.join('')
			: hex;
	if (!/^[0-9a-f]{6}$/i.test(full)) return '#7f8794';
	const [r, g, b] = [0, 2, 4].map((i) =>
		Number.parseInt(full.slice(i, i + 2), 16),
	);
	const y = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
	return `rgb(${y}, ${y}, ${y})`;
}

/**
 * A bot's Chara Critter or character/picture badge, with an activity dot.
 * Given an activity, a disabled bot's avatar is drawn in greyscale and its
 * Critter sleeps; an enabled bot's avatar stays in colour, its Critter acting
 * out the activity (asleep while the machine is stopped). The activity dot
 * keeps its colour. A Critter given an activity animates, unless the
 * `animateBotAvatars` setting is off.
 */
export function BotAvatar({
	bot,
	activity,
	size = 'md',
}: Readonly<{
	bot: Pick<
		BotProfile,
		'name' | 'colour' | 'avatar' | 'avatarStyle' | 'enabled'
	>;
	activity?: BotActivity;
	size?: 'sm' | 'hd' | 'md' | 'lg' | 'xl';
}>) {
	const rawId = useId();
	const animate = useBotAvatarsAnimated();
	// Isolate internal SVG <defs>/<clipPath> ids per mounted avatar so a hidden
	// copy (e.g. an inactive tab) can never break clipping on visible copies.
	const idPrefix = `ba_${rawId.replace(/[^A-Za-z0-9_-]/g, '')}_`;
	const picture = /^data:image\/(png|jpeg|webp|gif);base64,/.test(bot.avatar)
		? bot.avatar
		: undefined;
	const style = picture === undefined ? botAvatarStyle(bot) : 'character';
	// A profile that does not say reads as enabled.
	const greyscale = activity !== undefined && bot.enabled === false;
	const colour = bot.colour || '#7cc4f5';
	return (
		<span
			className={`bots-avatar bots-avatar--${size}${style === 'critter' ? ' bots-avatar--critter' : ''}${greyscale ? ' bots-avatar--greyscale' : ''}`}
			style={
				style === 'critter'
					? undefined
					: { background: greyscale ? greyOf(colour) : colour }
			}
			data-terminay-bot-avatar-style={style}
			data-terminay-bot-avatar-greyscale={greyscale ? 'true' : undefined}
			aria-hidden="true"
		>
			{picture !== undefined ? (
				<img src={picture} alt="" />
			) : style === 'critter' ? (
				<Avatar
					name={bot.name}
					theme="critter"
					variant="standalone"
					idPrefix={idPrefix}
					mono={greyscale}
					animated={animate && activity !== undefined}
					state={
						activity === undefined
							? 'idle'
							: greyscale
								? 'sleeping'
								: CRITTER_STATE[activity]
					}
				/>
			) : (
				bot.avatar.trim() || initials(bot.name)
			)}
			{activity === undefined ? null : (
				<i style={{ background: ACTIVITY_DOT[activity] }} />
			)}
		</span>
	);
}
