import type { ReactNode } from 'react';

const files = import.meta.glob<string>('../rules/*.md', {
	query: '?raw',
	import: 'default',
	eager: true,
});

export type RuleChapter = { id: string; title: string; text: string };

export const ruleChapters: RuleChapter[] = Object.entries(files)
	.map(([path, text]) => ({
		id: `rules-${path.replace(/^.*\/(.*)\.md$/, '$1').toLowerCase()}`,
		title: text.match(/^# (.*)$/m)?.[1] ?? path,
		text,
	}))
	.sort((a, b) => a.id.localeCompare(b.id));

function bold(text: string): ReactNode[] {
	return text
		.split('**')
		.map((part, index) => (index % 2 ? <b key={`${index}-${part}`}>{part}</b> : part));
}

function Block({ text }: { text: string }) {
	const lines = text.split('\n');
	if (lines.every((line) => line.startsWith('- ')))
		return (
			<ul>
				{lines.map((line) => (
					<li key={line}>{bold(line.slice(2))}</li>
				))}
			</ul>
		);
	if (lines[0]?.startsWith('|'))
		return (
			<table className="tds-table">
				<tbody>
					{lines
						.filter((line) => !/^\|[-| ]+\|$/.test(line))
						.map((line) => (
							<tr key={line}>
								{line
									.split('|')
									.slice(1, -1)
									.map((cell) => (
										<td key={cell}>{bold(cell.trim())}</td>
									))}
							</tr>
						))}
				</tbody>
			</table>
		);
	return <p>{bold(text)}</p>;
}

/** Renders the plain Markdown the rules are written in. */
export function Rules({ chapter }: { chapter: RuleChapter }) {
	return chapter.text.split(/^## /m).map((part, index) => {
		const [heading = '', ...rest] = part.split('\n');
		return (
			<section className="ks-rule" key={heading}>
				<h2>{index === 0 ? heading.replace('# ', '') : heading}</h2>
				{rest
					.join('\n')
					.split(/\n{2,}/)
					.map((block) => block.trim())
					.filter(Boolean)
					.map((block) => (
						<Block text={block} key={block} />
					))}
			</section>
		);
	});
}
