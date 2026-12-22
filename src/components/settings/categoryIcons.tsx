import type { ReactNode } from 'react';

function renderCategoryIcon(_title: string, children: ReactNode) {
	return (
		<svg
			width={18}
			height={18}
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth={1.5}
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
		>
			{children}
		</svg>
	);
}

/** The mark beside a Settings category in the sidebar. Decoration: the name is the row's text. */
export function getCategoryIcon(id: string) {
	switch (id) {
		case 'servers':
			return renderCategoryIcon(
				'Servers',
				<>
					<rect x="4" y="4" width="16" height="6" rx="1.5" />
					<rect x="4" y="14" width="16" height="6" rx="1.5" />
					<path d="M8 7h.01" />
					<path d="M8 17h.01" />
				</>,
			);
		case 'macros':
			return renderCategoryIcon(
				'Macros',
				<>
					<rect x="3" y="5" width="18" height="14" rx="2" />
					<path d="m7 10 2.5 2L7 14" />
					<path d="M12 14h5" />
				</>,
			);
		case 'workflows':
			return renderCategoryIcon(
				'Workflows',
				<>
					<circle cx="6" cy="6" r="2" />
					<circle cx="6" cy="18" r="2" />
					<path d="M6 8v8" />
					<path d="M11 6h9" />
					<path d="M11 12h9" />
					<path d="M11 18h9" />
				</>,
			);
		case 'remote':
			return renderCategoryIcon(
				'Remote access',
				<>
					<path d="M5 12a7 7 0 0 1 14 0" />
					<path d="M8.5 12a3.5 3.5 0 0 1 7 0" />
					<circle cx="12" cy="16" r="1.4" />
					<path d="M12 17.5v2.5" />
				</>,
			);
		case 'recording':
			return renderCategoryIcon(
				'Recording',
				<>
					<circle cx="12" cy="12" r="7" />
					<circle cx="12" cy="12" r="2.5" fill="currentColor" />
					<path d="M5 19l14-14" />
				</>,
			);
		case 'ai':
			return renderCategoryIcon(
				'AI',
				<>
					<path d="M12 3l1.7 4.6L18 9.3l-4.3 1.7L12 16l-1.7-5L6 9.3l4.3-1.7z" />
					<path d="M19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9z" />
					<path d="M5 14l.7 1.6L7 16l-1.3.4L5 18l-.7-1.6L3 16l1.3-.4z" />
				</>,
			);
		case 'shell':
			return renderCategoryIcon(
				'Shell',
				<>
					<path d="M4 7h16v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
					<path d="M4 7l3-3h10l3 3" />
					<path d="m9 12 2 2-2 2" />
					<line x1="13.5" y1="16" x2="16.5" y2="16" />
				</>,
			);
		case 'files':
			return renderCategoryIcon(
				'Files',
				<>
					<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
					<path d="M14 2v6h6" />
					<path d="M8 13h8M8 17h5" />
				</>,
			);
		case 'appearance':
			return renderCategoryIcon(
				'Appearance',
				<>
					<circle cx="12" cy="12" r="5" />
					<path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
				</>,
			);
		case 'cursor':
			return renderCategoryIcon(
				'Cursor',
				<path d="m4 4 7.07 17 2.51-7.39L21 11.07z" />,
			);
		case 'interaction':
			return renderCategoryIcon(
				'Interaction',
				<>
					<rect x="2" y="4" width="20" height="16" rx="2" />
					<path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
				</>,
			);
		case 'keyboard':
			return renderCategoryIcon(
				'Shortcuts',
				<>
					<rect x="3" y="5" width="18" height="14" rx="2" />
					<path d="M7 9h.01M11 9h.01M15 9h.01M17 13h.01M13 13H7" />
				</>,
			);
		case 'scrolling':
			return renderCategoryIcon(
				'Scrolling',
				<>
					<line x1="12" y1="5" x2="12" y2="19" />
					<polyline points="19 12 12 19 5 12" />
				</>,
			);
		case 'accessibility':
			return renderCategoryIcon(
				'Accessibility',
				<>
					<circle cx="12" cy="12" r="10" />
					<circle cx="12" cy="10" r="3" />
					<path d="M7 20.662V19a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v1.662" />
				</>,
			);
		case 'bots':
			return renderCategoryIcon(
				'Bots',
				<>
					<path d="M12 8V4H8" />
					<rect x="4" y="8" width="16" height="12" rx="2" />
					<path d="M2 14h2" />
					<path d="M20 14h2" />
					<path d="M15 13v2" />
					<path d="M9 13v2" />
				</>,
			);
		case 'extensions':
			return renderCategoryIcon(
				'Extensions',
				<path d="M15.39 4.39a1 1 0 0 0 1.68-.474 2.5 2.5 0 1 1 3.014 3.015 1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474 2.5 2.5 0 1 0-3.014 3.015 1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474 2.5 2.5 0 1 1-3.014-3.015 1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474 2.5 2.5 0 1 0 3.014-3.015 1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z" />,
			);
		case 'sync':
			return renderCategoryIcon(
				'Sync',
				<>
					<path d="m17 2 4 4-4 4" />
					<path d="M3 11v-1a4 4 0 0 1 4-4h14" />
					<path d="m7 22-4-4 4-4" />
					<path d="M21 13v1a4 4 0 0 1-4 4H3" />
				</>,
			);
		case 'updates':
			return renderCategoryIcon(
				'Updates',
				<>
					<path d="M21 12a9 9 0 1 1-2.64-6.36" />
					<polyline points="21 3 21 9 15 9" />
				</>,
			);
		case 'theme':
			return renderCategoryIcon(
				'Theme',
				<>
					<circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
					<circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
					<circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
					<circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
					<path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
				</>,
			);
		case 'import-export':
			return renderCategoryIcon(
				'Import & export',
				<>
					<path d="M4 8h13" />
					<path d="m14 5 3 3-3 3" />
					<path d="M20 16H7" />
					<path d="m10 13-3 3 3 3" />
				</>,
			);
		case 'diagnostics':
			return renderCategoryIcon(
				'Diagnostics',
				<>
					<circle cx="12" cy="12" r="9" />
					<path d="M12 8v4l2.5 2.5" />
				</>,
			);
		default:
			return renderCategoryIcon('Category', <circle cx="12" cy="12" r="10" />);
	}
}
