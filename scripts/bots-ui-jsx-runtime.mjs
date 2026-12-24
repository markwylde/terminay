// Test bundle only. SessionRow creates this JSX inside its memo boundary.
// Counting element creation catches wasted renders even when React never
// needs to change the DOM. Forward the original props and key unchanged.
import * as runtime from 'react/jsx-runtime';

export { Fragment } from 'react/jsx-runtime';

function observe(create) {
	return (type, props, key) => {
		const id = props?.['data-terminay-bot-session-row'];
		if (id !== undefined) window.__sessionRowRenders.push(id);
		return create(type, props, key);
	};
}

export const jsx = observe(runtime.jsx);
export const jsxs = observe(runtime.jsxs);
