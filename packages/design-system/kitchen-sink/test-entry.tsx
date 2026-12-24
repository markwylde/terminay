/** The kitchen sink's frames alone, for the browser tests: `#/<entry>?w=390&touch=1`. */
import { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ConfirmProvider, DesignRoot } from '../src/index.ts';
import { entries } from './entries.tsx';

function read() {
	const [path = '', query = ''] = location.hash.slice(1).split('?');
	const options = new URLSearchParams(query);
	return {
		id: path.replace(/^\//, ''),
		width: Number(options.get('w')) || 390,
		touch: options.get('touch') === '1',
	};
}

function App() {
	const [state, setState] = useState(read);
	useLayoutEffect(() => {
		const update = () => setState(read());
		addEventListener('hashchange', update);
		return () => removeEventListener('hashchange', update);
	}, []);
	const entry = entries.find((each) => each.id === state.id);
	if (!entry) return null;
	return (
		<div
			className="ks-frame"
			data-entry={entry.id}
			style={{ width: state.width, height: 800, position: 'relative', contain: 'layout paint' }}
		>
			<DesignRoot pointer={state.touch ? 'touch' : 'mouse'}>
				<ConfirmProvider>
					<entry.Demo key={`${entry.id}-${state.width}-${state.touch}`} />
				</ConfirmProvider>
			</DesignRoot>
		</div>
	);
}

Object.assign(window, { designSystemEntries: entries.map((entry) => entry.id) });
const root = document.getElementById('root');
if (root) createRoot(root).render(<App />);
