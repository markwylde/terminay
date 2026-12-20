import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfirmProvider, DesignRoot, Page, PageHeader, Row, Section } from '../src/index.ts';
import '../src/styles.css';
import './kitchen-sink.css';
import { entries } from './entries.tsx';
import { Rules, ruleChapters } from './rules.tsx';

const WIDTHS = [320, 390, 600, 960, 1280];

function read() {
	const [path = '', query = ''] = location.hash.slice(1).split('?');
	const options = new URLSearchParams(query);
	return {
		id: path.replace(/^\//, '') || (entries[0]?.id ?? ''),
		width: Number(options.get('w')) || 390,
		touch: options.get('touch') === '1',
		rulers: options.get('rulers') !== '0',
		theme: (['light', 'dark'] as const).find((each) => each === options.get('theme')) ?? 'system',
	};
}

type State = ReturnType<typeof read>;

function write({ id, width, touch, rulers, theme }: State) {
	const stated = theme === 'system' ? '' : `&theme=${theme}`;
	location.hash = `/${id}?w=${width}&touch=${touch ? 1 : 0}&rulers=${rulers ? 1 : 0}${stated}`;
}

function App() {
	const [state, setState] = useState(read);
	useEffect(() => {
		const update = () => setState(read());
		addEventListener('hashchange', update);
		return () => removeEventListener('hashchange', update);
	}, []);
	const change = (next: Partial<State>) => write({ ...state, ...next });
	const entry = entries.find((each) => each.id === state.id);
	const chapter = ruleChapters.find((each) => each.id === state.id);
	const groups = [...new Set(entries.map((each) => each.group))];
	const edge = state.width < 600 ? 16 : 24;
	return (
		<DesignRoot>
			<div className="ks">
				<nav className="ks-nav">
					<Page header={<PageHeader title="Kitchen sink" />}>
						{groups.map((group) => (
							<Section title={group} key={group}>
								{entries
									.filter((each) => each.group === group)
									.map((each) => (
										<Row
											key={each.id}
											title={each.title}
											selected={each.id === state.id}
											onPress={() => change({ id: each.id })}
										/>
									))}
							</Section>
						))}
						<Section title="Rules">
							<Row
								title="Visual guide"
								selected={state.id === 'guide'}
								onPress={() => change({ id: 'guide' })}
							/>
							{ruleChapters.map((each) => (
								<Row
									key={each.id}
									title={each.title}
									selected={each.id === state.id}
									onPress={() => change({ id: each.id })}
								/>
							))}
						</Section>
					</Page>
				</nav>
				{entry ? (
					<>
						<div className="ks-bar">
							<output>{state.width}px</output>
							<input
								type="range"
								aria-label="Frame width"
								min={320}
								max={1440}
								value={state.width}
								onChange={(event) => change({ width: Number(event.target.value) })}
							/>
							{(['system', 'light', 'dark'] as const).map((theme) => (
								<button
									type="button"
									className="tds-filter"
									key={theme}
									aria-pressed={theme === state.theme}
									onClick={() => change({ theme })}
								>
									{theme === 'system' ? 'System' : theme === 'light' ? 'Light' : 'Dark'}
								</button>
							))}
							{WIDTHS.map((width) => (
								<button
									type="button"
									className="tds-filter"
									key={width}
									aria-pressed={width === state.width}
									onClick={() => change({ width })}
								>
									{width}
								</button>
							))}
							<label>
								<input
									type="checkbox"
									checked={state.touch}
									onChange={(event) => change({ touch: event.target.checked })}
								/>
								Touch
							</label>
							<label>
								<input
									type="checkbox"
									checked={state.rulers}
									onChange={(event) => change({ rulers: event.target.checked })}
								/>
								Rulers
							</label>
						</div>
						<div className="ks-stage">
							<div className="ks-frame" style={{ width: state.width }} data-entry={entry.id}>
								<DesignRoot pointer={state.touch ? 'touch' : 'mouse'}>
									<ConfirmProvider>
										<entry.Demo key={entry.id} />
									</ConfirmProvider>
								</DesignRoot>
								{state.rulers && entry.ruled !== false ? (
									<>
										<i className="ks-ruler" style={{ left: edge - 1 }} />
										<i className="ks-ruler" data-label="" style={{ left: edge + 27 }} />
										<i className="ks-ruler" style={{ left: state.width - edge }} />
									</>
								) : null}
							</div>
						</div>
					</>
				) : state.id === 'guide' ? (
					<>
						<div className="ks-bar">Every rule drawn as a do and a don't</div>
						<iframe className="ks-guide" title="Visual guide" src="./guide.html" />
					</>
				) : chapter ? (
					<>
						<div className="ks-bar">{chapter.title}</div>
						<div style={{ overflow: 'auto' }}>
							<Rules chapter={chapter} />
						</div>
					</>
				) : null}
			</div>
		</DesignRoot>
	);
}

const root = document.getElementById('root');
/** The bar's System, Light and Dark (`?theme=`) state the appearance; System
 * follows the system, as a document that states none does. */
function applyTheme() {
	const { theme } = read();
	if (theme === 'system') document.documentElement.removeAttribute('data-tds-theme');
	else document.documentElement.setAttribute('data-tds-theme', theme);
}
applyTheme();
window.addEventListener('hashchange', applyTheme);

if (root) createRoot(root).render(<App />);
