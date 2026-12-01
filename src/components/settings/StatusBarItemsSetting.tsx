import { Actions, Button, CardPart, Form, MenuButton, type MenuItem, Row } from '@terminay/design-system';
import { type DragEvent, useState } from 'react';
import {
	DEFAULT_STATUS_BAR_ARRANGEMENT,
	placeStatusBarItem,
	type StatusBarArrangement,
	type StatusBarItemId,
	type StatusBarPlace,
	shiftStatusBarItem,
	statusBarItemAllows,
	statusBarItemName,
	unusedStatusBarItems,
} from '../../workspace/statusBarArrangement';

const DRAG_TYPE = 'application/x-terminay-status-bar-item';

const PLACES: readonly { place: StatusBarPlace; label: string; help: string }[] = [
	{ place: 'bar', label: 'Bar', help: 'Always in view, in this order.' },
	{ place: 'popup', label: 'Popup', help: 'Opens from the button at the end of the bar.' },
	{ place: 'away', label: 'Not used', help: 'Not shown, and not measured.' },
];

type StatusBarItemsSettingProps = {
	value: StatusBarArrangement;
	/** Saves at once: there is no button (rule 33). */
	onChange: (next: StatusBarArrangement) => void;
};

/** Where each status bar item sits and in what order (rule 54). Every move
 * can be made by dragging or from the item's menu. */
export function StatusBarItemsSetting({ onChange, value }: Readonly<StatusBarItemsSettingProps>) {
	const [dragged, setDragged] = useState<StatusBarItemId | null>(null);
	const itemsOf = (place: StatusBarPlace): readonly StatusBarItemId[] =>
		place === 'away' ? unusedStatusBarItems(value) : value[place];

	const menu = (id: StatusBarItemId, place: StatusBarPlace, index: number, count: number) => {
		const items: MenuItem[] = [];
		const [earlier, later] = place === 'bar' ? ['Move left', 'Move right'] : ['Move up', 'Move down'];
		if (place !== 'away' && index > 0) {
			items.push({ id: 'earlier', label: earlier, onSelect: () => onChange(shiftStatusBarItem(value, id, -1)) });
		}
		if (place !== 'away' && index < count - 1) {
			items.push({ id: 'later', label: later, onSelect: () => onChange(shiftStatusBarItem(value, id, 1)) });
		}
		const to = (target: StatusBarPlace, label: string) => {
			if (target === place || !statusBarItemAllows(id, target)) return;
			items.push({
				id: target,
				label,
				line: items.length > 0 && !items.some((item) => ['bar', 'popup', 'away'].includes(item.id)),
				onSelect: () => onChange(placeStatusBarItem(value, id, target)),
			});
		};
		to('bar', 'Move to bar');
		to('popup', 'Move to popup');
		to('away', 'Do not use');
		return items;
	};

	const drop = (event: DragEvent, place: StatusBarPlace, before?: StatusBarItemId) => {
		const id = dragged;
		if (id === null || !event.dataTransfer.types.includes(DRAG_TYPE)) return;
		event.preventDefault();
		event.stopPropagation();
		setDragged(null);
		onChange(placeStatusBarItem(value, id, place, before));
	};
	const allow = (event: DragEvent, place: StatusBarPlace) => {
		if (dragged === null || !statusBarItemAllows(dragged, place)) return;
		event.preventDefault();
		event.dataTransfer.dropEffect = 'move';
	};

	return (
		<Form card label="Status bar items">
			{PLACES.map(({ help, label, place }) => {
				const items = itemsOf(place);
				return (
					<div
						// The heading and its rows stay parts of the one card.
						style={{ display: 'contents' }}
						data-status-bar-place={place}
						key={place}
						onDragOver={(event) => allow(event, place)}
						onDrop={(event) => drop(event, place)}
					>
						<CardPart label={label} help={help} />
						{items.map((id, index) => (
								<Row
									action={
										<MenuButton
											icon="more"
											items={menu(id, place, index, items.length)}
											label={statusBarItemName(id)}
										/>
									}
									data-status-bar-item={id}
									draggable
									key={id}
									onDragEnd={() => setDragged(null)}
									onDragStart={(event) => {
										event.dataTransfer.setData(DRAG_TYPE, id);
										event.dataTransfer.effectAllowed = 'move';
										setDragged(id);
									}}
									onDrop={(event) => drop(event, place, id)}
									title={statusBarItemName(id)}
								/>
						))}
					</div>
				);
			})}
			<Actions>
				<Button onClick={() => onChange(DEFAULT_STATUS_BAR_ARRANGEMENT)}>Reset status bar</Button>
			</Actions>
		</Form>
	);
}
