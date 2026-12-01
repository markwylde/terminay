import { Icon, MenuButton } from '@terminay/design-system';
import { ChevronDown } from 'lucide-react';

/**
 * One option of a working surface's toolbar: its name and value on the
 * button, and the values as a menu with the chosen one ticked.
 */
export function ViewOptionMenu<T extends string>({
	name,
	label,
	value,
	options,
	onChange,
	id,
}: Readonly<{
	/** Said on the button before the value: "Sort". */
	name: string;
	/** What the menu is for: "Sort task groups". */
	label: string;
	value: T;
	options: readonly { readonly value: T; readonly label: string }[];
	onChange: (value: T) => void;
	id: string;
}>) {
	const current = options.find((option) => option.value === value)?.label ?? value;
	return (
		<MenuButton
			label={label}
			data={{ 'data-view-option': id }}
			items={options.map((option) => ({
				id: option.value,
				label: option.label,
				checked: option.value === value,
				onSelect: () => onChange(option.value),
				data: { 'data-view-option-value': `${id}:${option.value}` },
			}))}
		>
			{`${name}: ${current}`}
			<Icon of={ChevronDown} />
		</MenuButton>
	);
}
