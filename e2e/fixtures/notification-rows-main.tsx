import { Dark, DesignRoot } from '@terminay/design-system'
import '@terminay/design-system/styles.css'
import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../../src/index.css'
import '../../src/App.css'
import '../../src/workspace/homeOverview.css'
import type { TerminalActivityOverviewItem } from '../../src/workspace/activityStates'
import { NotificationsWidget } from '../../src/workspace/homeOverviewWidgets'
import { serverUpgradeNotificationItem } from '../../src/workspace/serverUpgradeNotifications'
import { CompactNotifications, TerminalActivityOverview } from '../../src/workspace/TerminalActivityOverview'

/**
 * Every notification the app raises, drawn by the product's own components:
 * `?surface=menu` (the header's list), `sheet` (the phone's) or `home` (the
 * Home widget).
 */
const now = Date.now()
const minutes = (count: number) => now - count * 60_000

function terminalItem(id: string, over: Partial<TerminalActivityOverviewItem>): TerminalActivityOverviewItem {
	return {
		category: 'agent',
		color: '',
		emoji: '',
		isAgentStatus: true,
		notificationId: id,
		panelId: id,
		projectEmoji: '',
		projectId: 'project-a',
		projectTitle: 'terminay',
		sessionId: id,
		state: 'done',
		title: 'Terminay bot progress widget',
		...over,
	}
}

const items: TerminalActivityOverviewItem[] = [
	terminalItem('bot', {
		category: 'bot',
		isAgentStatus: false,
		state: 'attention',
		since: minutes(7),
		title: 'Terminay',
		bot: {
			serverId: 'server-a',
			botId: 'bot-a',
			name: 'Terminay',
			avatar: 'T',
			colour: '#e8923a',
			count: 1,
			throughSequence: 1,
			excerpt:
				'#1332: PR #1373 merged (6f64e06f); merged comment posted. The coding terminal was told to archive the change and remove its worktree.',
		},
	}),
	terminalItem('waiting', { state: 'waiting', since: minutes(8), title: 'Fix login' }),
	terminalItem('blocked', { state: 'blocked', since: minutes(8), title: 'Upgrade deps' }),
	terminalItem('sent', {
		category: 'info',
		isAgentStatus: false,
		state: 'attention',
		since: minutes(9),
		title: 'deploy',
		sent: {
			title: 'Deploy finished',
			body: 'api is live on production. Two migrations ran, the cache was cleared and the smoke tests passed against the new release.',
		},
	}),
	terminalItem('bell', { category: 'terminal', isAgentStatus: false, state: 'attention', since: minutes(11), title: 'ssh prod' }),
	terminalItem('finished', { since: minutes(12) }),
	terminalItem('command', { category: 'terminal', isAgentStatus: false, state: 'unviewed', since: minutes(14), title: 'npm test' }),
	serverUpgradeNotificationItem({
		id: 'upgrade-failed',
		profileId: 'server-a',
		tone: 'failure',
		text: 'Studio could not be upgraded and is still on 2.14.0. The download did not match its checksum.',
		raisedAt: minutes(20),
	}),
	serverUpgradeNotificationItem({
		id: 'upgrade-done',
		profileId: 'server-a',
		tone: 'success',
		text: 'Studio is now on 2.15.0.',
		raisedAt: minutes(30),
	}),
	terminalItem('saved', {
		category: 'file',
		isAgentStatus: false,
		state: 'unviewed',
		since: minutes(40),
		title: 'xclio-rack-3d.html',
		savedFile: {
			id: 'saved',
			name: 'xclio-rack-3d.html',
			savedAt: minutes(40),
			token: 'token',
			openKind: 'browser',
		},
	}),
]

/** One of each category, for `?set=categories`. */
const sent = (category: TerminalActivityOverviewItem['category'], title: string, body: string, age: number) =>
	terminalItem(category, { category, isAgentStatus: false, state: 'attention', since: minutes(age), title: 'deploy', sent: { title, body } })
const pick = (id: string) => items.filter((item) => item.notificationId === id)
const categories: TerminalActivityOverviewItem[] = [
	...pick('bot'),
	...pick('waiting'),
	...pick('finished'),
	...pick('command'),
	sent('run-passed', 'CI passed', 'PR #1373: 23 checks passed', 3),
	sent('run-failed', 'CI failed', 'PR #1380: typecheck failed in 41 seconds', 4),
	sent('info', 'Nightly report', 'Three packages have new releases', 5),
	sent('success', 'Deploy finished', 'api is live on production', 6),
	sent('warning', 'Disk almost full', '4 GB left on /var/lib', 10),
	sent('error', 'Deploy failed', 'The smoke tests could not reach api.internal after four attempts, so it was rolled back.', 11),
	...pick('upgrade-failed'),
	...pick('upgrade-done'),
	...pick('saved'),
	// Both lines have more to say than fits, and the row has actions of its own.
	...pick('saved').map((item) => ({
		...item,
		notificationId: 'saved-long',
		savedFile: item.savedFile && { ...item.savedFile, id: 'saved-long', name: 'quarterly-infrastructure-cost-report-with-appendices-final-v3.html' },
	})),
	{
		...sent('info', 'x', 'y', 50),
		notificationId: 'untitled',
		sent: { body: 'The nightly import finished with eleven rows skipped because their dates were in the future' },
	},
]

const query = new URLSearchParams(window.location.search)
const shown = query.get('set') === 'categories' ? categories : items

const nothing = () => {}

function Menu() {
	const ref = useRef<HTMLDivElement>(null)
	const [open, setOpen] = useState(false)
	return (
		<div className="header-actions" style={{ display: 'flex', justifyContent: 'flex-end', height: 36, paddingRight: 120, background: '#0b0d10' }}>
			<TerminalActivityOverview
				activityMenuRef={ref}
				isOpen={open}
				notifications={shown}
				onActivate={nothing}
				onClose={() => setOpen(false)}
				onDismiss={nothing}
				onDismissAll={nothing}
				onToggle={() => setOpen(!open)}
			/>
		</div>
	)
}

function Sheet() {
	const [open, setOpen] = useState(true)
	if (!open) return null
	return (
		<CompactNotifications
			notifications={shown}
			onActivate={nothing}
			onClose={() => setOpen(false)}
			onDismiss={nothing}
			onDismissAll={nothing}
		/>
	)
}

function Home() {
	// Stands in for the bot posting again: the same row with another message.
	const [posted, setPosted] = useState(false)
	const rows = posted
		? shown.map((item) => (item.bot ? { ...item, bot: { ...item.bot, excerpt: 'Now #1380 is merged too, and its worktree is gone with the rest of them.' } } : item))
		: shown
	type Props = Parameters<typeof NotificationsWidget>[0]
	return (
		<Dark>
			{/* The widget shows five at a time; `from` picks which. A Home tile is
			   this wide, so a long message is cut. */}
			<div className="home-widget" style={{ width: 420, padding: 16, background: 'var(--tds-row)' }}>
				<NotificationsWidget
					overview={{ notifications: rows.slice(Number(query.get('from') ?? 0)) } as unknown as Props['overview']}
					actions={{ onActivateNotification: nothing, onDismissNotification: nothing, onDismissAllNotifications: nothing } as unknown as Props['actions']}
					recordings={undefined as unknown as Props['recordings']}
					now={now}
				/>
			</div>
			<button type="button" onClick={() => setPosted(true)}>Post again</button>
		</Dark>
	)
}

const surface = query.get('surface') ?? 'menu'
const root = document.getElementById('notification-rows-root')
if (root === null) throw new Error('fixture root is missing')
createRoot(root).render(
	<DesignRoot>
		{surface === 'home' ? (
			<Home />
		) : surface === 'sheet' ? (
			<Sheet />
		) : (
			<Menu />
		)}
	</DesignRoot>,
)
