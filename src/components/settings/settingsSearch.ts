import type { SettingsSectionDefinition } from '../../terminalSettings';

/** Settings text spells it "colour"; someone may search for "color". */
const searchable = (text: string): string =>
	text.toLowerCase().replace(/color/gu, 'colour');

/** Whether a search finds a section, by its own words or by one of its settings. */
export function settingsSectionMatches(
	section: Pick<SettingsSectionDefinition, 'title' | 'description' | 'fields'>,
	query: string,
): boolean {
	const wanted = searchable(query.trim());
	return [
		section.title,
		section.description,
		...section.fields.flatMap((field) => [
			field.label,
			field.description,
			field.key,
			field.keywords?.join(' ') ?? '',
		]),
	].some((text) => searchable(text).includes(wanted));
}
