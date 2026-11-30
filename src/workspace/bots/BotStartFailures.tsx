/** Warnings for user messages whose execution failed to start, with Retry and Dismiss. */
import { Button } from '@terminay/design-system';
import type { BotMessage } from '@terminay/protocol';

export function BotStartFailures({
	failures,
	recovering,
	onRecover,
}: Readonly<{
	failures: readonly BotMessage[];
	/** The message being retried or dismissed, if any. */
	recovering: string | undefined;
	onRecover: (message: BotMessage, action: 'retry' | 'dismiss') => void;
}>) {
	return failures.map((m) => (
		<div
			key={m.id}
			className="bots-start-failure"
			data-terminay-bot-start-failure={m.id}
		>
			<span className="bots-start-failure__text">{m.dispatch?.error}</span>
			<span className="bots-start-failure__actions">
				<Button
					off={recovering !== undefined}
					data-terminay-bot-start-failure-retry="true"
					onClick={() => onRecover(m, 'retry')}
				>
					{recovering === m.id ? 'Retrying…' : 'Retry'}
				</Button>
				<Button
					kind="quiet"
					off={recovering !== undefined}
					data-terminay-bot-start-failure-dismiss="true"
					onClick={() => onRecover(m, 'dismiss')}
				>
					Dismiss
				</Button>
			</span>
		</div>
	));
}
