import { Button, Status } from '@terminay/design-system';
import type { BotPermission } from '@terminay/protocol';

export function PermissionPrompt({
	permission,
	onDecide,
	disabled = false,
}: Readonly<{
	permission: BotPermission;
	onDecide: (optionId: string) => void;
	/** True while a decision is in flight. */
	disabled?: boolean;
}>) {
	const toolCall = permission.toolCall as Record<string, unknown> | null;
	const title =
		typeof toolCall?.title === 'string' && toolCall.title.length > 0
			? toolCall.title
			: 'A tool';
	return (
		<fieldset
			className="bots-card bots-ask"
			aria-label="Permission request"
			data-terminay-bot-permission={permission.id}
		>
			<span className="bots-ask__status">
				<Status status="needs-you" />
			</span>
			<b>{title}</b>
			<div className="bots-ask__options">
				{permission.options.map((option) => (
					<Button
						key={option.optionId}
						off={disabled}
						onClick={() => onDecide(option.optionId)}
						data-terminay-bot-permission-option={option.optionId}
					>
						{option.name}
					</Button>
				))}
			</div>
		</fieldset>
	);
}
